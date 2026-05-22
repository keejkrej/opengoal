import { Args, Command, Options } from "@effect/cli";
import { FileSystem } from "@effect/platform";
import { Console, Effect, Option, Schema } from "effect";
import { CriteriaSpec } from "../domain/schemas.js";
import { GoalNotFoundError } from "../errors.js";
import { OpenGoalConfig } from "../config/OpenGoalConfig.js";
import { GoalStore } from "../services/GoalStore.js";
import { Orchestrator } from "../services/Orchestrator.js";

const goalIdOpt = Options.text("goal-id").pipe(Options.optional);
const interactiveOpt = Options.boolean("interactive").pipe(Options.withDefault(false));
const replanGlobalOpt = Options.boolean("replan-global").pipe(Options.withDefault(false));
const criteriaFileOpt = Options.file("criteria").pipe(Options.optional);
const idOpt = Options.text("id").pipe(Options.optional);
const modelOpt = Options.text("model").pipe(Options.optional);

const decodeCriteria = Schema.decodeUnknown(CriteriaSpec);

const resolveGoalId = (goalId: Option.Option<string>) =>
  Effect.gen(function* () {
    if (Option.isSome(goalId)) return goalId.value;
    const store = yield* GoalStore;
    const registry = yield* store.readRegistry();
    if (registry.activeGoalId) return registry.activeGoalId;
    return yield* Effect.fail(new GoalNotFoundError({ goalId: "(none)" }));
  });

const loadCriteria = (file: Option.Option<string>) =>
  Effect.gen(function* () {
    if (Option.isNone(file)) return { shell: [] as string[] };
    const fs = yield* FileSystem.FileSystem;
    const raw = yield* fs.readFileString(file.value);
    return yield* decodeCriteria(JSON.parse(raw) as unknown);
  });

const launchTui = Effect.gen(function* () {
  const config = yield* OpenGoalConfig;
  yield* Effect.promise(async () => {
    const { runTui } = await import("../tui/app.js");
    await runTui({ cwd: config.cwd });
  });
});

const root = Command.make("opengoal", {}, () => launchTui);

const list = Command.make("list", {}, () =>
  Effect.gen(function* () {
    const store = yield* GoalStore;
    const registry = yield* store.readRegistry();
    for (const g of registry.goals) {
      yield* Console.log(
        `${g.id}\t${g.status}\tcycle ${g.cycle}\t${g.milestonesDone}/${g.milestonesTotal}\t${g.objective.slice(0, 60)}`,
      );
    }
  }),
);

const newCmd = Command.make(
  "new",
  { objective: Args.text({ name: "objective" }), criteria: criteriaFileOpt, id: idOpt, model: modelOpt },
  ({ objective, criteria, id, model }) =>
    Effect.gen(function* () {
      const orch = yield* Orchestrator;
      const spec = yield* loadCriteria(criteria);
      const goalId = yield* orch.createSession({ objective, criteria: spec, id: Option.getOrUndefined(id) });
      const config = yield* OpenGoalConfig;
      const store = yield* GoalStore;
      if (Option.isSome(model)) {
        const cfgOpt = yield* store.readConfig(goalId);
        if (Option.isSome(cfgOpt)) {
          yield* store.writeConfig(goalId, { ...cfgOpt.value, model: model.value });
        }
      }
      yield* Console.log(`Created goal: ${goalId}`);
      yield* Console.log(`  ${config.cwd}/.goals/${goalId}`);
    }),
);

const switchCmd = Command.make("switch", { goalId: Args.text({ name: "goalId" }) }, ({ goalId }) =>
  Effect.gen(function* () {
    const orch = yield* Orchestrator;
    yield* orch.setActive(goalId);
    yield* Console.log(`Active goal: ${goalId}`);
  }),
);

const status = Command.make("status", { goalId: goalIdOpt }, ({ goalId }) =>
  Effect.gen(function* () {
    const id = yield* resolveGoalId(goalId);
    const store = yield* GoalStore;
    const configOpt = yield* store.readConfig(id);
    const checkpointOpt = yield* store.readCheckpoint(id);
    if (Option.isNone(configOpt)) return yield* Effect.fail(new GoalNotFoundError({ goalId: id }));
    yield* Console.log(JSON.stringify({ goalId: id, config: configOpt.value, checkpoint: Option.getOrUndefined(checkpointOpt) }, null, 2));
  }),
);

const run = Command.make(
  "run",
  { goalId: goalIdOpt, interactive: interactiveOpt, replanGlobal: replanGlobalOpt },
  ({ goalId, interactive, replanGlobal }) =>
    Effect.gen(function* () {
      const id = yield* resolveGoalId(goalId);
      const orch = yield* Orchestrator;
      const result = yield* orch.run(id, { interactive, replanGlobal, echoStdout: true });
      yield* Console.log(JSON.stringify(result));
      if (result.status !== "complete") {
        yield* Effect.sync(() => {
          process.exitCode = 1;
        });
      }
    }),
);

const resume = Command.make("resume", { goalId: goalIdOpt }, ({ goalId }) =>
  Effect.gen(function* () {
    const id = yield* resolveGoalId(goalId);
    const orch = yield* Orchestrator;
    const result = yield* orch.run(id, { echoStdout: true });
    yield* Console.log(JSON.stringify(result));
  }),
);

const pause = Command.make("pause", { goalId: goalIdOpt }, ({ goalId }) =>
  Effect.gen(function* () {
    const id = yield* resolveGoalId(goalId);
    const orch = yield* Orchestrator;
    yield* orch.pause(id);
    yield* Console.log(`Pause requested for ${id}`);
  }),
);

const deleteCmd = Command.make("delete", { goalId: Args.text({ name: "goalId" }) }, ({ goalId }) =>
  Effect.gen(function* () {
    const orch = yield* Orchestrator;
    yield* orch.deleteSession(goalId);
    yield* Console.log(`Deleted goal: ${goalId}`);
  }),
);

const tui = Command.make("tui", {}, () => launchTui);

export const openGoalCommand = root.pipe(
  Command.withSubcommands([list, newCmd, switchCmd, status, run, resume, pause, deleteCmd, tui]),
);

export const openGoalCli = Command.run(openGoalCommand, {
  name: "OpenGoal",
  version: "0.1.0",
});
