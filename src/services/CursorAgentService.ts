import { Agent, CursorAgentError, type Run, type RunResult, type SDKAgent, type SDKMessage } from "@cursor/sdk";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Context, Effect, Layer, Option, Redacted, Scope } from "effect";
import { AgentServiceError, ConfigError } from "../errors.js";
import { OpenGoalConfig } from "../config/OpenGoalConfig.js";
import { GoalPaths } from "./GoalStore.js";

export type RunMode = "plan" | "agent";

export class CursorAgentService extends Context.Tag("@opengoal/CursorAgentService")<
  CursorAgentService,
  {
    readonly withAgent: <A>(
      goalId: string,
      agentId: string | undefined,
      use: (agent: SDKAgent) => Effect.Effect<A, AgentServiceError | ConfigError | import("../errors.js").StoreError, import("@effect/platform").CommandExecutor.CommandExecutor>,
    ) => Effect.Effect<
      A,
      AgentServiceError | ConfigError | import("../errors.js").StoreError,
      Scope.Scope | import("@effect/platform").CommandExecutor.CommandExecutor
    >;
    readonly send: (agent: SDKAgent, prompt: string, mode: RunMode) => Effect.Effect<Run, AgentServiceError>;
    readonly drainRun: (
      run: Run,
      label: string,
      opts?: { echoStdout?: boolean },
    ) => Effect.Effect<{ text: string; status: string }, AgentServiceError>;
  }
>() {}

const goalMcpConfig = (goalDir: string) => {
  const jsScript = fileURLToPath(new URL("../mcp/goal-server.js", import.meta.url));
  const tsScript = fileURLToPath(new URL("../mcp/goal-server.ts", import.meta.url));
  const useTsx = !existsSync(jsScript);
  return {
    type: "stdio" as const,
    command: useTsx ? (process.platform === "win32" ? "npx.cmd" : "npx") : process.execPath,
    args: useTsx ? ["tsx", tsScript, goalDir] : [jsScript, goalDir],
    cwd: process.cwd(),
  };
};

const collectStreamHint = (event: SDKMessage, hints: string[]) => {
  if (event.type === "status" && (event.status === "ERROR" || event.status === "EXPIRED" || event.status === "CANCELLED")) {
    if (event.message) hints.push(event.message);
    return;
  }
  if (event.type === "tool_call" && event.status === "error") {
    const detail = typeof event.result === "string" ? event.result : JSON.stringify(event.result ?? "tool failed");
    hints.push(`${event.name}: ${detail}`);
  }
};

const formatRunFailure = (label: string, run: Run, result: RunResult, hints: readonly string[]): string => {
  const parts = [`${label} failed`, `run ${run.id}`, `status ${result.status}`];
  const summary = result.result ?? run.result;
  if (summary) parts.push(summary);
  if (hints.length > 0) parts.push(hints.join("; "));
  return parts.join(": ");
};

export const CursorAgentServiceLive = Layer.effect(
  CursorAgentService,
  Effect.gen(function* () {
    const config = yield* OpenGoalConfig;
    const paths = yield* GoalPaths;

    const requireApiKey = () =>
      Option.match(config.apiKey, {
        onNone: () => Effect.fail(new ConfigError({ message: "CURSOR_API_KEY is required" })),
        onSome: (key) => Effect.succeed(Redacted.value(key)),
      });

    return {
      withAgent: (goalId, agentId, use) =>
        Effect.gen(function* () {
          const apiKey = yield* requireApiKey();
          return yield* Effect.acquireUseRelease(
            Effect.tryPromise({
              try: async () => {
                const base = {
                  apiKey,
                  model: { id: config.model },
                  local: { cwd: config.cwd, settingSources: [] as [] },
                  mcpServers: { goal: goalMcpConfig(paths.paths(goalId).dir) },
                };
                return agentId ? await Agent.resume(agentId, base) : await Agent.create(base);
              },
              catch: (e) =>
                new AgentServiceError({
                  message: e instanceof CursorAgentError ? e.message : String(e),
                  retryable: e instanceof CursorAgentError ? e.isRetryable : false,
                }),
            }),
            (agent) => use(agent),
            (agent) => Effect.tryPromise(() => agent[Symbol.asyncDispose]()).pipe(Effect.catchAll(() => Effect.void)),
          );
        }),
      send: (agent, prompt, mode) => {
        const wrapped =
          mode === "plan"
            ? `[PLAN MODE]\n\n${prompt}`
            : `[AGENT MODE]\n\n${prompt}`;
        return Effect.tryPromise({
          try: () => agent.send(wrapped),
          catch: (e) =>
            new AgentServiceError({
              message: e instanceof CursorAgentError ? e.message : String(e),
              retryable: e instanceof CursorAgentError ? e.isRetryable : false,
            }),
        });
      },
      drainRun: (run, label, opts) =>
        Effect.tryPromise({
          try: async () => {
            const echoStdout = opts?.echoStdout ?? false;
            let text = "";
            const hints: string[] = [];
            if (run.supports("stream")) {
              for await (const event of run.stream()) {
                collectStreamHint(event, hints);
                if (event.type === "assistant") {
                  for (const block of event.message.content) {
                    if (block.type === "text") {
                      text += block.text;
                      if (echoStdout) process.stdout.write(block.text);
                    }
                  }
                }
              }
            }
            const result = await run.wait();
            if (echoStdout) process.stdout.write("\n");
            if (result.status === "error" || result.status === "cancelled") {
              throw new Error(formatRunFailure(label, run, result, hints));
            }
            return { text, status: result.status };
          },
          catch: (e) =>
            new AgentServiceError({
              message: e instanceof Error ? e.message : String(e),
              retryable: e instanceof CursorAgentError ? e.isRetryable : true,
            }),
        }),
    };
  }),
);
