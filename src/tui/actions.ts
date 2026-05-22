import { Effect } from "effect";
import { OpenGoalLive } from "../layers/OpenGoalLive.js";
import { Orchestrator } from "../services/Orchestrator.js";
import type { GoalRunResult } from "../domain/schemas.js";

const run = <A, E, R>(program: Effect.Effect<A, E, R>) =>
  Effect.runPromise(program.pipe(Effect.provide(OpenGoalLive)) as Effect.Effect<A, E, never>);

export const createGoal = (objective: string) =>
  run(
    Effect.gen(function* () {
      const orch = yield* Orchestrator;
      const goalId = yield* orch.createSession({ objective, criteria: { shell: [] } });
      yield* orch.setActive(goalId);
      return goalId;
    }),
  );

export const switchGoal = (goalId: string) =>
  run(
    Effect.gen(function* () {
      const orch = yield* Orchestrator;
      yield* orch.setActive(goalId);
    }),
  );

export const resumeGoal = (goalId: string): Promise<GoalRunResult> =>
  run(
    Effect.gen(function* () {
      const orch = yield* Orchestrator;
      return yield* orch.run(goalId);
    }),
  );

export const pauseGoal = (goalId: string) =>
  run(
    Effect.gen(function* () {
      const orch = yield* Orchestrator;
      yield* orch.pause(goalId);
    }),
  );

export const deleteGoal = (goalId: string) =>
  run(
    Effect.gen(function* () {
      const orch = yield* Orchestrator;
      yield* orch.deleteSession(goalId);
    }),
  );
