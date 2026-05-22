import { Command as PlatformCommand, CommandExecutor, FileSystem } from "@effect/platform";
import { Context, Effect, Layer, Option } from "effect";
import { CriteriaResult, CriteriaSpec } from "../domain/schemas.js";
import { StoreError } from "../errors.js";
import { GoalStore } from "./GoalStore.js";

export class CriteriaService extends Context.Tag("@opengoal/CriteriaService")<
  CriteriaService,
  {
    readonly run: (
      goalId: string,
      criteria: CriteriaSpec,
    ) => Effect.Effect<CriteriaResult, StoreError, CommandExecutor.CommandExecutor>;
  }
>() {}

export const CriteriaServiceLive = Layer.effect(
  CriteriaService,
  Effect.gen(function* () {
    const store = yield* GoalStore;
    const fs = yield* FileSystem.FileSystem;

    return {
      run: (goalId, criteria) =>
        Effect.gen(function* () {
          const checks: Array<CriteriaResult["checks"][number]> = [];

          for (const cmd of criteria.shell ?? []) {
            const code = yield* PlatformCommand.make(cmd).pipe(
              PlatformCommand.runInShell(process.platform === "win32" ? "cmd.exe" : true),
              PlatformCommand.exitCode,
              Effect.catchAll(() => Effect.succeed(1)),
            );
            checks.push({
              name: `shell: ${cmd}`,
              passed: code === 0,
              detail: code === 0 ? "exit 0" : `exit ${code}`,
            });
          }

          for (const file of criteria.files ?? []) {
            const exists = yield* fs.exists(file.path).pipe(Effect.catchAll(() => Effect.succeed(false)));
            const wantExists = file.exists !== false;
            checks.push({
              name: `file: ${file.path}`,
              passed: exists === wantExists,
              detail: exists ? "exists" : "missing",
            });
          }

          if (criteria.stories?.requireAllPass !== false) {
            const tasks = yield* store.readTasks(goalId);
            if (Option.isNone(tasks)) {
              checks.push({ name: "stories: all pass", passed: false, detail: "no tasks.json" });
            } else {
              const allPass = tasks.value.userStories.every((s) => s.passes);
              const pending = tasks.value.userStories.filter((s) => !s.passes).map((s) => s.id);
              checks.push({
                name: "stories: all pass",
                passed: allPass,
                detail: allPass ? "all stories pass" : `pending: ${pending.join(", ")}`,
              });
            }
          }

          const result: CriteriaResult = {
            passed: checks.every((c) => c.passed),
            checks,
            ranAt: new Date().toISOString(),
          };
          yield* store.writeLastCriteria(goalId, result);
          return result;
        }),
    };
  }),
);
