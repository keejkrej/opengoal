#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import fs from "node:fs/promises";
import path from "node:path";
import { Effect } from "effect";
import type { Checkpoint, GoalConfig } from "../domain/schemas.js";
import { decodeCheckpoint, decodeGoalConfig } from "../domain/schemas.js";

const goalDir = process.argv[2];
if (!goalDir) {
  console.error("usage: goal-server.js <goalDir>");
  process.exit(1);
}

const configPath = path.join(goalDir, "goal.json");
const checkpointPath = path.join(goalDir, "checkpoint.json");

const nowIso = () => new Date().toISOString();

const readJson = async <A>(file: string, decode: (u: unknown) => Effect.Effect<A, unknown>): Promise<A | null> => {
  try {
    const raw = await fs.readFile(file, "utf8");
    return await Effect.runPromise(decode(JSON.parse(raw) as unknown));
  } catch {
    return null;
  }
};

const writeJsonAtomic = async (file: string, value: unknown): Promise<void> => {
  const dir = path.dirname(file);
  await fs.mkdir(dir, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await fs.rename(tmp, file);
};

async function readConfig(): Promise<GoalConfig | null> {
  return readJson(configPath, decodeGoalConfig);
}

async function readCheckpoint(): Promise<Checkpoint | null> {
  return readJson(checkpointPath, decodeCheckpoint);
}

async function writeCheckpoint(cp: Checkpoint): Promise<void> {
  await writeJsonAtomic(checkpointPath, cp);
}

const server = new Server({ name: "opengoal", version: "0.1.0" }, { capabilities: { tools: {} } });

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "get_goal",
      description: "Get current goal status, objective, and usage fields",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "create_goal",
      description: "Create goal when none exists (orchestrator use)",
      inputSchema: {
        type: "object",
        properties: {
          objective: { type: "string" },
          token_budget: { type: "number" },
        },
        required: ["objective"],
      },
    },
    {
      name: "update_goal",
      description: "Mark goal complete or blocked",
      inputSchema: {
        type: "object",
        properties: {
          status: { type: "string", enum: ["complete", "blocked"] },
        },
        required: ["status"],
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const name = request.params.name;
  const args = (request.params.arguments ?? {}) as Record<string, unknown>;

  if (name === "get_goal") {
    const config = await readConfig();
    const checkpoint = await readCheckpoint();
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({ goal: { config, checkpoint } }, null, 2),
        },
      ],
    };
  }

  if (name === "create_goal") {
    const existing = await readConfig();
    if (existing) {
      return {
        content: [{ type: "text", text: "cannot create: goal already exists" }],
        isError: true,
      };
    }
    const objective = String(args.objective ?? "");
    const cp = await readCheckpoint();
    if (cp) {
      await writeCheckpoint({ ...cp, updatedAt: nowIso() });
    }
    return {
      content: [{ type: "text", text: JSON.stringify({ objective, status: "active" }) }],
    };
  }

  if (name === "update_goal") {
    const status = String(args.status ?? "");
    if (status !== "complete" && status !== "blocked") {
      return {
        content: [{ type: "text", text: "update_goal only accepts complete or blocked" }],
        isError: true,
      };
    }
    const checkpoint = await readCheckpoint();
    if (!checkpoint) {
      return { content: [{ type: "text", text: "no checkpoint" }], isError: true };
    }
    const next = {
      ...checkpoint,
      status: status === "complete" ? ("complete" as const) : ("blocked" as const),
      updatedAt: nowIso(),
      inFlight: null,
    };
    await writeCheckpoint(next);
    return {
      content: [{ type: "text", text: JSON.stringify({ status: next.status }) }],
    };
  }

  return { content: [{ type: "text", text: `unknown tool: ${name}` }], isError: true };
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
