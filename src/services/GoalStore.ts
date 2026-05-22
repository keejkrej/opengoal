import { FileSystem, Path } from "@effect/platform";
import { Context, Effect, Layer, Option, Stream } from "effect";
import {
  Checkpoint,
  CriteriaResult,
  GoalConfig,
  GoalsRegistry,
  MilestonesFile,
  RegistryEntry,
  TasksFile,
  decodeCheckpoint,
  decodeCriteriaResult,
  decodeGoalConfig,
  decodeGoalsRegistry,
  decodeMilestonesFile,
  decodeTasksFile,
} from "../domain/schemas.js";
import { GoalNotFoundError, StoreError } from "../errors.js";
import { OpenGoalConfig } from "../config/OpenGoalConfig.js";

export class GoalPaths extends Context.Tag("@opengoal/GoalPaths")<
  GoalPaths,
  {
    readonly goalsRoot: string;
    readonly registryPath: string;
    readonly goalDir: (goalId: string) => string;
    readonly paths: (goalId: string) => GoalDirPaths;
  }
>() {}

export interface GoalDirPaths {
  dir: string;
  config: string;
  checkpoint: string;
  lock: string;
  pauseRequested: string;
  globalPlan: string;
  milestones: string;
  cyclePlan: string;
  tasks: string;
  progress: string;
  stateBlock: string;
  events: string;
  artifacts: string;
  lastCriteria: string;
  runs: string;
}

const readJson = <A>(
  fs: FileSystem.FileSystem,
  path: string,
  decode: (u: unknown) => Effect.Effect<A, unknown>,
): Effect.Effect<Option.Option<A>, StoreError> =>
  Effect.gen(function* () {
    const exists = yield* fs.exists(path).pipe(
      Effect.mapError((e) => new StoreError({ path, cause: String(e) })),
    );
    if (!exists) return Option.none();
    const raw = yield* fs.readFileString(path).pipe(
      Effect.mapError((e) => new StoreError({ path, cause: String(e) })),
    );
    const parsed = JSON.parse(raw) as unknown;
    const decoded = yield* decode(parsed).pipe(
      Effect.mapError((e) => new StoreError({ path, cause: String(e) })),
    );
    return Option.some(decoded);
  });

const writeJsonAtomic = (fs: FileSystem.FileSystem, path: string, value: unknown) =>
  Effect.gen(function* () {
    const dir = path.replace(/[/\\][^/\\]+$/, "");
    yield* fs.makeDirectory(dir, { recursive: true }).pipe(Effect.catchAll(() => Effect.void));
    const tmp = `${path}.${process.pid}.tmp`;
    yield* fs.writeFileString(tmp, `${JSON.stringify(value, null, 2)}\n`).pipe(
      Effect.mapError((e) => new StoreError({ path, cause: String(e) })),
    );
    yield* fs.rename(tmp, path).pipe(Effect.mapError((e) => new StoreError({ path, cause: String(e) })));
  });

const emptyRegistry = (): GoalsRegistry => ({ version: 1, goals: [] });

export class GoalStore extends Context.Tag("@opengoal/GoalStore")<
  GoalStore,
  {
    readonly readConfig: (goalId: string) => Effect.Effect<Option.Option<GoalConfig>, StoreError>;
    readonly writeConfig: (goalId: string, config: GoalConfig) => Effect.Effect<void, StoreError>;
    readonly readCheckpoint: (goalId: string) => Effect.Effect<Option.Option<Checkpoint>, StoreError>;
    readonly writeCheckpoint: (goalId: string, checkpoint: Checkpoint) => Effect.Effect<void, StoreError>;
    readonly readRegistry: () => Effect.Effect<GoalsRegistry, StoreError>;
    readonly writeRegistry: (registry: GoalsRegistry) => Effect.Effect<void, StoreError>;
    readonly readGlobalPlan: (goalId: string) => Effect.Effect<string, StoreError>;
    readonly writeGlobalPlan: (goalId: string, content: string) => Effect.Effect<void, StoreError>;
    readonly readCyclePlan: (goalId: string) => Effect.Effect<string, StoreError>;
    readonly writeCyclePlan: (goalId: string, content: string) => Effect.Effect<void, StoreError>;
    readonly readMilestones: (goalId: string) => Effect.Effect<Option.Option<MilestonesFile>, StoreError>;
    readonly writeMilestones: (goalId: string, data: MilestonesFile) => Effect.Effect<void, StoreError>;
    readonly readTasks: (goalId: string) => Effect.Effect<Option.Option<TasksFile>, StoreError>;
    readonly writeTasks: (goalId: string, data: TasksFile) => Effect.Effect<void, StoreError>;
    readonly readProgress: (goalId: string) => Effect.Effect<string, StoreError>;
    readonly appendProgress: (goalId: string, text: string) => Effect.Effect<void, StoreError>;
    readonly writeStateBlock: (goalId: string, content: string) => Effect.Effect<void, StoreError>;
    readonly readStateBlock: (goalId: string) => Effect.Effect<string, StoreError>;
    readonly appendEvent: (goalId: string, event: unknown) => Effect.Effect<void, StoreError>;
    readonly eventsStream: (goalId: string) => Stream.Stream<string, StoreError>;
    readonly readLastCriteria: (goalId: string) => Effect.Effect<Option.Option<CriteriaResult>, StoreError>;
    readonly writeLastCriteria: (goalId: string, result: CriteriaResult) => Effect.Effect<void, StoreError>;
    readonly requestPause: (goalId: string) => Effect.Effect<void, StoreError>;
    readonly isPauseRequested: (goalId: string) => Effect.Effect<boolean, StoreError>;
    readonly clearPauseRequest: (goalId: string) => Effect.Effect<void, StoreError>;
    readonly initGoalLayout: (goalId: string) => Effect.Effect<void, StoreError>;
    readonly syncRegistryEntry: (goalId: string, entry: RegistryEntry) => Effect.Effect<void, StoreError>;
    readonly deleteGoal: (goalId: string) => Effect.Effect<void, StoreError | GoalNotFoundError>;
  }
>() {}

export const GoalPathsLive = Layer.effect(
  GoalPaths,
  Effect.gen(function* () {
    const path = yield* Path.Path;
    const config = yield* OpenGoalConfig;
    const goalsRoot = path.join(config.cwd, ".goals");
    const registryPath = path.join(goalsRoot, "registry.json");
    const goalDir = (goalId: string) => path.join(goalsRoot, goalId);
    const paths = (goalId: string): GoalDirPaths => {
      const dir = goalDir(goalId);
      return {
        dir,
        config: path.join(dir, "goal.json"),
        checkpoint: path.join(dir, "checkpoint.json"),
        lock: path.join(dir, "lock"),
        pauseRequested: path.join(dir, "pause.requested"),
        globalPlan: path.join(dir, "global-plan.md"),
        milestones: path.join(dir, "milestones.json"),
        cyclePlan: path.join(dir, "cycle-plan.md"),
        tasks: path.join(dir, "tasks.json"),
        progress: path.join(dir, "progress.txt"),
        stateBlock: path.join(dir, "state-block.md"),
        events: path.join(dir, "events.ndjson"),
        artifacts: path.join(dir, "artifacts"),
        lastCriteria: path.join(dir, "artifacts", "last-criteria.json"),
        runs: path.join(dir, "runs"),
      };
    };
    return { goalsRoot, registryPath, goalDir, paths };
  }),
);

export const GoalStoreLive = Layer.effect(
  GoalStore,
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const paths = yield* GoalPaths;

    const readText = (file: string) =>
      fs.readFileString(file).pipe(
        Effect.catchAll(() => Effect.succeed("")),
        Effect.mapError((e) => new StoreError({ path: file, cause: String(e) })),
      );

    const writeTextAtomic = (file: string, content: string) =>
      Effect.gen(function* () {
        const dir = file.replace(/[/\\][^/\\]+$/, "");
        yield* fs.makeDirectory(dir, { recursive: true }).pipe(Effect.catchAll(() => Effect.void));
        const tmp = `${file}.${process.pid}.tmp`;
        yield* fs.writeFileString(tmp, content).pipe(
          Effect.mapError((e) => new StoreError({ path: file, cause: String(e) })),
        );
        yield* fs.rename(tmp, file).pipe(Effect.mapError((e) => new StoreError({ path: file, cause: String(e) })));
      });

    return {
      readConfig: (goalId) => readJson(fs, paths.paths(goalId).config, decodeGoalConfig),
      writeConfig: (goalId, config) => writeJsonAtomic(fs, paths.paths(goalId).config, config),
      readCheckpoint: (goalId) => readJson(fs, paths.paths(goalId).checkpoint, decodeCheckpoint),
      writeCheckpoint: (goalId, checkpoint) => writeJsonAtomic(fs, paths.paths(goalId).checkpoint, checkpoint),
      readRegistry: () =>
        readJson(fs, paths.registryPath, decodeGoalsRegistry).pipe(
          Effect.map((o) => Option.getOrElse(o, emptyRegistry)),
        ),
      writeRegistry: (registry) => writeJsonAtomic(fs, paths.registryPath, registry),
      readGlobalPlan: (goalId) => readText(paths.paths(goalId).globalPlan),
      writeGlobalPlan: (goalId, content) => writeTextAtomic(paths.paths(goalId).globalPlan, content),
      readCyclePlan: (goalId) => readText(paths.paths(goalId).cyclePlan),
      writeCyclePlan: (goalId, content) => writeTextAtomic(paths.paths(goalId).cyclePlan, content),
      readMilestones: (goalId) => readJson(fs, paths.paths(goalId).milestones, decodeMilestonesFile),
      writeMilestones: (goalId, data) => writeJsonAtomic(fs, paths.paths(goalId).milestones, data),
      readTasks: (goalId) => readJson(fs, paths.paths(goalId).tasks, decodeTasksFile),
      writeTasks: (goalId, data) => writeJsonAtomic(fs, paths.paths(goalId).tasks, data),
      readProgress: (goalId) => readText(paths.paths(goalId).progress),
      appendProgress: (goalId, text) =>
        fs.writeFileString(paths.paths(goalId).progress, `\n${text}\n`, { flag: "a" }).pipe(
          Effect.mapError((e) => new StoreError({ path: paths.paths(goalId).progress, cause: String(e) })),
        ),
      writeStateBlock: (goalId, content) => writeTextAtomic(paths.paths(goalId).stateBlock, content),
      readStateBlock: (goalId) => readText(paths.paths(goalId).stateBlock),
      appendEvent: (goalId, event) => {
        const payload = typeof event === "object" && event !== null ? (event as Record<string, unknown>) : { value: event };
        const line = `${JSON.stringify({ ...payload, at: new Date().toISOString() })}\n`;
        return fs.writeFileString(paths.paths(goalId).events, line, { flag: "a" }).pipe(
          Effect.mapError((e) => new StoreError({ path: paths.paths(goalId).events, cause: String(e) })),
        );
      },
      eventsStream: (goalId) =>
        Stream.fromEffect(readText(paths.paths(goalId).events)).pipe(
          Stream.map((content) => content.split("\n").filter(Boolean)),
          Stream.flatMap(Stream.fromIterable),
          Stream.mapError((e) => new StoreError({ path: paths.paths(goalId).events, cause: String(e) })),
        ),
      readLastCriteria: (goalId) => readJson(fs, paths.paths(goalId).lastCriteria, decodeCriteriaResult),
      writeLastCriteria: (goalId, result) => writeJsonAtomic(fs, paths.paths(goalId).lastCriteria, result),
      requestPause: (goalId) => writeTextAtomic(paths.paths(goalId).pauseRequested, new Date().toISOString()),
      isPauseRequested: (goalId) =>
        fs.exists(paths.paths(goalId).pauseRequested).pipe(
          Effect.mapError((e) => new StoreError({ path: paths.paths(goalId).pauseRequested, cause: String(e) })),
        ),
      clearPauseRequest: (goalId) =>
        fs.remove(paths.paths(goalId).pauseRequested).pipe(Effect.catchAll(() => Effect.void)),
      initGoalLayout: (goalId) =>
        Effect.gen(function* () {
          const p = paths.paths(goalId);
          yield* fs.makeDirectory(p.dir, { recursive: true }).pipe(
            Effect.catchAll((e) => Effect.fail(new StoreError({ path: p.dir, cause: String(e) }))),
          );
          yield* fs.makeDirectory(p.artifacts, { recursive: true }).pipe(
            Effect.catchAll((e) => Effect.fail(new StoreError({ path: p.artifacts, cause: String(e) }))),
          );
          yield* fs.makeDirectory(p.runs, { recursive: true }).pipe(
            Effect.catchAll((e) => Effect.fail(new StoreError({ path: p.runs, cause: String(e) }))),
          );
          const exists = yield* fs.exists(p.progress).pipe(
            Effect.mapError((e) => new StoreError({ path: p.progress, cause: String(e) })),
          );
          if (!exists) {
            yield* writeTextAtomic(p.progress, `# Goal progress\nStarted: ${new Date().toISOString()}\n---\n`);
          }
        }),
      syncRegistryEntry: (goalId, entry) =>
        Effect.gen(function* () {
          const registry = yield* readJson(fs, paths.registryPath, decodeGoalsRegistry).pipe(
            Effect.map((o) => Option.getOrElse(o, emptyRegistry)),
          );
          let goals = [...registry.goals];
          const idx = goals.findIndex((g) => g.id === goalId);
          if (idx >= 0) goals[idx] = entry;
          else goals = [entry, ...goals];
          goals.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
          yield* writeJsonAtomic(fs, paths.registryPath, { ...registry, goals });
        }),
      deleteGoal: (goalId) =>
        Effect.gen(function* () {
          const dir = paths.paths(goalId).dir;
          const exists = yield* fs.exists(dir).pipe(
            Effect.mapError((e) => new StoreError({ path: dir, cause: String(e) })),
          );
          if (!exists) {
            return yield* Effect.fail(new GoalNotFoundError({ goalId }));
          }
          yield* fs.remove(dir, { recursive: true }).pipe(
            Effect.mapError((e) => new StoreError({ path: dir, cause: String(e) })),
          );
          const registry = yield* readJson(fs, paths.registryPath, decodeGoalsRegistry).pipe(
            Effect.map((o) => Option.getOrElse(o, emptyRegistry)),
          );
          const goals = registry.goals.filter((g) => g.id !== goalId);
          const activeGoalId =
            registry.activeGoalId === goalId ? goals[0]?.id : registry.activeGoalId;
          const next: GoalsRegistry = activeGoalId
            ? { version: 1, goals, activeGoalId }
            : { version: 1, goals };
          yield* writeJsonAtomic(fs, paths.registryPath, next);
        }),
    };
  }),
);

export const slugifyObjective = (objective: string): string => {
  const base = objective
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const suffix = Date.now().toString(36).slice(-4);
  return base ? `${base}-${suffix}` : `goal-${suffix}`;
};
