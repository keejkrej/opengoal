import { FileSystem } from "@effect/platform";
import { Context, Effect, Layer } from "effect";
import { LockError } from "../errors.js";
import { GoalPaths } from "./GoalStore.js";

export class GoalLock extends Context.Tag("@opengoal/GoalLock")<
  GoalLock,
  {
    readonly acquire: (goalId: string) => Effect.Effect<{ release: Effect.Effect<void> }, LockError>;
  }
>() {}

const STALE_MS = 5 * 60 * 1000;

export const GoalLockLive = Layer.effect(
  GoalLock,
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const paths = yield* GoalPaths;

    const isStale = (lockPath: string) =>
      Effect.gen(function* () {
        const exists = yield* fs.exists(lockPath).pipe(Effect.catchAll(() => Effect.succeed(false)));
        if (!exists) return true;
        const raw = yield* fs.readFileString(lockPath).pipe(Effect.catchAll(() => Effect.succeed("")));
        try {
          const lock = JSON.parse(raw) as { pid: number; startedAt: string };
          const age = Date.now() - new Date(lock.startedAt).getTime();
          if (age > STALE_MS) return true;
          try {
            process.kill(lock.pid, 0);
            return false;
          } catch {
            return true;
          }
        } catch {
          return true;
        }
      });

    return {
      acquire: (goalId) =>
        Effect.gen(function* () {
          const lockPath = paths.paths(goalId).lock;
          for (let attempt = 0; attempt < 20; attempt++) {
            const payload = JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() });
            const created = yield* fs
              .writeFileString(lockPath, payload, { flag: "wx" })
              .pipe(Effect.as(true), Effect.catchAll(() => Effect.succeed(false)));
            if (created) {
              return {
                release: fs.remove(lockPath).pipe(Effect.catchAll(() => Effect.void)),
              };
            }
            const stale = yield* isStale(lockPath);
            if (stale) yield* fs.remove(lockPath).pipe(Effect.catchAll(() => Effect.void));
            yield* Effect.sleep("250 millis");
          }
          return yield* Effect.fail(new LockError({ path: lockPath, reason: "timeout" }));
        }),
    };
  }),
);
