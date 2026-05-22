import { Context, Effect, Either, Layer, Option } from "effect";
import { CommandExecutor, FileSystem } from "@effect/platform";
import {
  Checkpoint,
  GoalConfig,
  GoalRunResult,
  MilestonesFile,
  Phase,
  RegistryEntry,
  TasksFile,
  decodeMilestonesFile,
  decodeTasksFile,
} from "../domain/schemas.js";
import { ConfigError, GoalNotFoundError, LockError, OpenGoalError, StoreError, AgentServiceError } from "../errors.js";
import { OpenGoalConfig } from "../config/OpenGoalConfig.js";
import { CriteriaService } from "./CriteriaService.js";
import { CursorAgentService } from "./CursorAgentService.js";
import { GoalLock } from "./GoalLock.js";
import { GoalPaths, GoalStore, slugifyObjective } from "./GoalStore.js";
import { cyclePlanPrompt, executePrompt, extractJsonBlock, globalPlanPrompt } from "./Prompts.js";

export class Orchestrator extends Context.Tag("@opengoal/Orchestrator")<
  Orchestrator,
  {
    readonly createSession: (args: {
      objective: string;
      criteria: GoalConfig["criteria"];
      id?: string;
    }) => Effect.Effect<string, StoreError>;
    readonly run: (
      goalId: string,
      opts?: { interactive?: boolean; replanGlobal?: boolean; echoStdout?: boolean },
    ) => Effect.Effect<
      GoalRunResult,
      GoalNotFoundError | LockError | StoreError | AgentServiceError | ConfigError,
      CommandExecutor.CommandExecutor
    >;
    readonly pause: (goalId: string) => Effect.Effect<void, GoalNotFoundError | StoreError>;
    readonly setActive: (goalId: string) => Effect.Effect<void, GoalNotFoundError | StoreError>;
    readonly deleteSession: (goalId: string) => Effect.Effect<void, GoalNotFoundError | StoreError | LockError | OpenGoalError>;
  }
>() {}

const nowIso = () => new Date().toISOString();

const buildStateBlock = (
  config: GoalConfig,
  checkpoint: Checkpoint,
  globalPlan: string,
  cyclePlan: string,
  progress: string,
  milestones: MilestonesFile["milestones"],
): string => {
  const implemented = milestones.filter((m) => m.status === "done").map((m) => `- ${m.id}: ${m.title}`).join("\n");
  const remaining = milestones.filter((m) => m.status !== "done").map((m) => `- ${m.id}: ${m.title}`).join("\n");
  return `## Goal summary\n\n### Objective\n${config.objective}\n\n### Implemented\n${implemented || "(none)"}\n\n### Remaining\n${remaining || "(none)"}\n\n### Cycle ${checkpoint.cycle}\nPhase: ${checkpoint.phase}\n\n${cyclePlan ? `### Cycle plan\n${cyclePlan.slice(0, 1500)}` : ""}\n\n### Progress tail\n${progress.split("\n").slice(-20).join("\n")}\n\n### Global plan excerpt\n${globalPlan.slice(0, 2000)}`;
};

const syncEntry = (
  goalId: string,
  config: GoalConfig,
  checkpoint: Checkpoint,
  milestones: MilestonesFile["milestones"],
): RegistryEntry => ({
  id: goalId,
  objective: config.objective,
  status: checkpoint.status,
  phase: checkpoint.phase,
  cycle: checkpoint.cycle,
  milestonesDone: milestones.filter((m) => m.status === "done").length,
  milestonesTotal: milestones.length,
  targetMilestone: checkpoint.targetMilestone,
  agentId: checkpoint.agentId,
  updatedAt: checkpoint.updatedAt,
});

export const OrchestratorLive = Layer.effect(
  Orchestrator,
  Effect.gen(function* () {
    const store = yield* GoalStore;
    const paths = yield* GoalPaths;
    const fs = yield* FileSystem.FileSystem;
    const lock = yield* GoalLock;
    const agentSvc = yield* CursorAgentService;
    const criteriaSvc = yield* CriteriaService;
    const appConfig = yield* OpenGoalConfig;

    const persist = (goalId: string, config: GoalConfig, checkpoint: Checkpoint) =>
      Effect.gen(function* () {
        const milestones = Option.getOrElse(yield* store.readMilestones(goalId), () => ({ milestones: [] }));
        yield* store.writeCheckpoint(goalId, checkpoint);
        yield* store.syncRegistryEntry(goalId, syncEntry(goalId, config, checkpoint, milestones.milestones));
        const globalPlan = yield* store.readGlobalPlan(goalId);
        const cyclePlan = yield* store.readCyclePlan(goalId);
        const progress = yield* store.readProgress(goalId);
        yield* store.writeStateBlock(
          goalId,
          buildStateBlock(config, checkpoint, globalPlan, cyclePlan, progress, milestones.milestones),
        );
      });

    return {
      createSession: ({ objective, criteria, id }) =>
        Effect.gen(function* () {
          const goalId = id ?? slugifyObjective(objective);
          yield* store.initGoalLayout(goalId);
          const config: GoalConfig = {
            version: 1,
            id: goalId,
            objective,
            criteria,
            runtime: "local",
            model: appConfig.model,
            maxCycles: appConfig.maxCycles,
            createdAt: nowIso(),
          };
          yield* store.writeConfig(goalId, config);
          const checkpoint: Checkpoint = {
            version: 1,
            status: "paused",
            phase: "init",
            nextPhase: "globalPlanning",
            cycle: 0,
            runtime: "local",
            cwd: appConfig.cwd,
            inFlight: null,
            updatedAt: nowIso(),
          };
          yield* store.writeCheckpoint(goalId, checkpoint);
          yield* store.syncRegistryEntry(goalId, syncEntry(goalId, config, checkpoint, []));
          const registry = yield* store.readRegistry();
          yield* store.writeRegistry({ ...registry, activeGoalId: goalId });
          return goalId;
        }),

      setActive: (goalId) =>
        Effect.gen(function* () {
          const configOpt = yield* store.readConfig(goalId);
          if (Option.isNone(configOpt)) {
            return yield* Effect.fail(new GoalNotFoundError({ goalId }));
          }
          const registry = yield* store.readRegistry();
          yield* store.writeRegistry({ ...registry, activeGoalId: goalId });
        }),

      pause: (goalId) =>
        Effect.gen(function* () {
          const configOpt = yield* store.readConfig(goalId);
          if (Option.isNone(configOpt)) {
            return yield* Effect.fail(new GoalNotFoundError({ goalId }));
          }
          yield* store.requestPause(goalId);
        }),

      deleteSession: (goalId) =>
        Effect.gen(function* () {
          const configOpt = yield* store.readConfig(goalId);
          if (Option.isNone(configOpt)) {
            return yield* Effect.fail(new GoalNotFoundError({ goalId }));
          }
          const checkpointOpt = yield* store.readCheckpoint(goalId);
          const checkpoint = Option.getOrUndefined(checkpointOpt);
          if (checkpoint?.status === "active" && checkpoint.inFlight) {
            return yield* Effect.fail(
              new OpenGoalError({ message: `Goal ${goalId} is running — pause it before deleting` }),
            );
          }
          const lockPath = paths.paths(goalId).lock;
          const locked = yield* fs.exists(lockPath).pipe(Effect.catchAll(() => Effect.succeed(false)));
          if (locked) {
            return yield* Effect.fail(new LockError({ path: lockPath, reason: "goal is locked" }));
          }
          yield* store.deleteGoal(goalId);
        }),

      run: (goalId, opts) =>
        Effect.gen(function* () {
          const configOpt = yield* store.readConfig(goalId);
          if (Option.isNone(configOpt)) {
            return yield* Effect.fail(new GoalNotFoundError({ goalId }));
          }
          const config = configOpt.value;
          const handle = yield* lock.acquire(goalId);
          const result = yield* Effect.scoped(
            Effect.gen(function* () {
              yield* Effect.addFinalizer(() => handle.release);
              let checkpoint: Checkpoint = Option.getOrElse(yield* store.readCheckpoint(goalId), () => ({
                version: 1,
                status: "active",
                phase: "init",
                cycle: 0,
                runtime: "local",
                cwd: appConfig.cwd,
                inFlight: null,
                updatedAt: nowIso(),
              }));
              let phase: Phase = checkpoint.nextPhase ?? checkpoint.phase;
              if (phase === "init") phase = checkpoint.cycle === 0 ? "globalPlanning" : "cyclePlanning";

              return yield* agentSvc.withAgent(goalId, checkpoint.agentId, (agent) =>
                Effect.gen(function* () {
                  checkpoint = { ...checkpoint, agentId: agent.agentId, status: "active", updatedAt: nowIso() };
                  yield* persist(goalId, config, checkpoint);

                  while (true) {
                    if (yield* store.isPauseRequested(goalId)) {
                      yield* store.clearPauseRequest(goalId);
                      checkpoint = { ...checkpoint, status: "paused", inFlight: null, updatedAt: nowIso() };
                      yield* persist(goalId, config, checkpoint);
                      return { status: "paused" as const, goalId, cycle: checkpoint.cycle };
                    }
                    if (checkpoint.cycle >= (config.maxCycles ?? appConfig.maxCycles)) {
                      checkpoint = { ...checkpoint, status: "paused", updatedAt: nowIso() };
                      yield* persist(goalId, config, checkpoint);
                      return { status: "max_cycles" as const, goalId, cycle: checkpoint.cycle };
                    }

                    checkpoint = { ...checkpoint, phase, updatedAt: nowIso() };
                    yield* persist(goalId, config, checkpoint);
                    yield* store.appendEvent(goalId, { type: "phase", phase, cycle: checkpoint.cycle });

                    const goalDir = paths.paths(goalId).dir;

                    if (phase === "globalPlanning") {
                      const existing = yield* store.readGlobalPlan(goalId);
                      if (!existing || opts?.replanGlobal) {
                        const run = yield* agentSvc.send(agent, globalPlanPrompt(config, goalDir), "plan");
                        const { text } = yield* agentSvc.drainRun(run, "globalPlanning", opts);
                        const parsed = extractJsonBlock(text);
                        if (parsed) {
                          const decoded = yield* decodeMilestonesFile(parsed).pipe(Effect.option);
                          if (Option.isSome(decoded)) yield* store.writeMilestones(goalId, decoded.value);
                        }
                      }
                      phase = "cyclePlanning";
                    } else if (phase === "cyclePlanning") {
                      const milestonesForPlan = Option.getOrElse(yield* store.readMilestones(goalId), () => ({
                        milestones: [],
                      }));
                      const activeMilestone = milestonesForPlan.milestones.find((m) => m.status === "in_progress");
                      if (activeMilestone && activeMilestone.id !== checkpoint.targetMilestone) {
                        checkpoint = { ...checkpoint, targetMilestone: activeMilestone.id };
                      }

                      const prompt = cyclePlanPrompt({
                        config,
                        goalDir,
                        globalPlan: yield* store.readGlobalPlan(goalId),
                        milestonesJson: JSON.stringify(milestonesForPlan, null, 2),
                        progress: yield* store.readProgress(goalId),
                        stateBlock: yield* store.readStateBlock(goalId),
                        cycle: checkpoint.cycle,
                      });
                      const run = yield* agentSvc.send(agent, prompt, "plan");
                      const drained = yield* agentSvc.drainRun(run, "cyclePlanning", opts).pipe(Effect.either);
                      let tasksOpt = Option.none<TasksFile>();

                      if (Either.isRight(drained)) {
                        const parsed = extractJsonBlock(drained.right.text);
                        if (parsed) {
                          tasksOpt = yield* decodeTasksFile(parsed).pipe(Effect.option);
                        }
                      }

                      if (Option.isNone(tasksOpt)) {
                        const onDisk = yield* store.readTasks(goalId);
                        const expectedTarget = activeMilestone?.id ?? checkpoint.targetMilestone;
                        if (
                          Option.isSome(onDisk) &&
                          expectedTarget &&
                          onDisk.value.targetMilestone === expectedTarget
                        ) {
                          tasksOpt = onDisk;
                        }
                      }

                      if (Either.isLeft(drained) && Option.isNone(tasksOpt)) {
                        return yield* Effect.fail(drained.left);
                      }

                      if (Option.isSome(tasksOpt)) {
                        yield* store.writeTasks(goalId, tasksOpt.value);
                        checkpoint = { ...checkpoint, targetMilestone: tasksOpt.value.targetMilestone };
                      }

                      if (Either.isLeft(drained)) {
                        yield* store.appendEvent(goalId, {
                          type: "planWarning",
                          phase: "cyclePlanning",
                          message: drained.left.message,
                        });
                      }

                      phase = opts?.interactive ? "planReview" : "executing";
                    } else if (phase === "planReview") {
                      phase = "executing";
                    } else if (phase === "executing") {
                      const tasks = Option.getOrElse(yield* store.readTasks(goalId), () => ({
                        targetMilestone: "",
                        userStories: [],
                      }));
                      checkpoint = { ...checkpoint, targetMilestone: tasks.targetMilestone ?? checkpoint.targetMilestone };
                      const prompt = executePrompt({
                        config,
                        goalDir,
                        globalPlan: yield* store.readGlobalPlan(goalId),
                        cyclePlan: yield* store.readCyclePlan(goalId),
                        tasksJson: JSON.stringify(tasks, null, 2),
                        stateBlock: yield* store.readStateBlock(goalId),
                        targetMilestone: checkpoint.targetMilestone,
                      });
                      const run = yield* agentSvc.send(agent, prompt, "agent");
                      yield* agentSvc.drainRun(run, "executing", opts);
                      phase = "evaluating";
                    } else if (phase === "evaluating") {
                      const cpFresh = yield* store.readCheckpoint(goalId);
                      if (Option.isSome(cpFresh) && cpFresh.value.status === "complete") {
                        return { status: "complete" as const, goalId, cycle: checkpoint.cycle };
                      }
                      const criteria = yield* criteriaSvc.run(goalId, config.criteria);
                      yield* store.appendEvent(goalId, { type: "criteria", result: criteria });

                      let milestones = Option.getOrElse(yield* store.readMilestones(goalId), () => ({ milestones: [] }));
                      const target = checkpoint.targetMilestone;
                      let nextTarget = checkpoint.targetMilestone;
                      if (target && criteria.passed) {
                        milestones = {
                          milestones: milestones.milestones.map((m) => {
                            if (m.id === target && m.status !== "done") return { ...m, status: "done" as const };
                            return m;
                          }),
                        };
                        const next = milestones.milestones.find(
                          (m) =>
                            m.status === "pending" &&
                            m.dependsOn.every((d) => milestones.milestones.find((x) => x.id === d)?.status === "done"),
                        );
                        if (next) {
                          milestones = {
                            milestones: milestones.milestones.map((m) =>
                              m.id === next.id ? { ...m, status: "in_progress" as const } : m,
                            ),
                          };
                          nextTarget = next.id;
                        } else if (
                          milestones.milestones.length > 0 &&
                          milestones.milestones.every((m) => m.status === "done")
                        ) {
                          checkpoint = {
                            ...checkpoint,
                            status: "complete",
                            inFlight: null,
                            updatedAt: nowIso(),
                          };
                          yield* persist(goalId, config, checkpoint);
                          return { status: "complete" as const, goalId, cycle: checkpoint.cycle };
                        }
                        yield* store.writeMilestones(goalId, milestones);
                      }

                      const after = yield* store.readCheckpoint(goalId);
                      if (Option.isSome(after) && after.value.status === "complete") {
                        return { status: "complete" as const, goalId, cycle: checkpoint.cycle };
                      }
                      if (Option.isSome(after) && after.value.status === "blocked") {
                        return { status: "blocked" as const, goalId, cycle: checkpoint.cycle };
                      }

                      if (!criteria.passed) {
                        const streak: number = (checkpoint.blockedStreak ?? 0) + 1;
                        checkpoint = { ...checkpoint, blockedStreak: streak };
                        if (streak >= 3) {
                          checkpoint = { ...checkpoint, status: "blocked", updatedAt: nowIso() };
                          yield* persist(goalId, config, checkpoint);
                          return { status: "blocked" as const, goalId, cycle: checkpoint.cycle };
                        }
                        phase = "cyclePlanning";
                      } else {
                        checkpoint = {
                          ...checkpoint,
                          blockedStreak: 0,
                          cycle: checkpoint.cycle + 1,
                          targetMilestone: nextTarget,
                        };
                        phase = "cyclePlanning";
                      }
                    } else {
                      phase = "cyclePlanning";
                    }

                    checkpoint = {
                      ...checkpoint,
                      nextPhase: phase,
                      lastCompletedPhase: checkpoint.phase,
                      inFlight: null,
                      updatedAt: nowIso(),
                    };
                    yield* persist(goalId, config, checkpoint);
                  }
                }),
              );
            }),
          );
          return result;
        }),
    };
  }),
);
