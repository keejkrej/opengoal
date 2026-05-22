import fs from "node:fs/promises";
import path from "node:path";
import watcher from "@parcel/watcher";
import type {
  Checkpoint,
  CriteriaResult,
  GoalConfig,
  GoalsRegistry,
  MilestonesFile,
  RegistryEntry,
  TasksFile,
} from "../domain/schemas.js";
import {
  decodeCheckpoint,
  decodeCriteriaResult,
  decodeGoalConfig,
  decodeGoalsRegistry,
  decodeMilestonesFile,
  decodeTasksFile,
} from "../domain/schemas.js";
import { Effect } from "effect";

export interface GoalViewModel {
  entry: RegistryEntry;
  config?: GoalConfig;
  checkpoint?: Checkpoint;
  globalPlan: string;
  cyclePlan: string;
  milestones: MilestonesFile["milestones"];
  tasks: TasksFile["userStories"];
  targetMilestone?: string;
  criteria?: CriteriaResult | null;
}

const goalsRoot = (cwd: string) => path.join(cwd, ".goals");

const readText = async (file: string): Promise<string> => {
  try {
    return await fs.readFile(file, "utf8");
  } catch {
    return "";
  }
};

const readJson = async <A>(file: string, decode: (u: unknown) => Effect.Effect<A, unknown>): Promise<A | null> => {
  try {
    const raw = await fs.readFile(file, "utf8");
    return await Effect.runPromise(decode(JSON.parse(raw) as unknown));
  } catch {
    return null;
  }
};

const entryFromDisk = async (cwd: string, goalId: string): Promise<RegistryEntry | null> => {
  const dir = path.join(goalsRoot(cwd), goalId);
  const config = await readJson(path.join(dir, "goal.json"), decodeGoalConfig);
  if (!config) return null;

  const checkpoint = await readJson(path.join(dir, "checkpoint.json"), decodeCheckpoint);
  const milestones = (await readJson(path.join(dir, "milestones.json"), decodeMilestonesFile))?.milestones ?? [];

  return {
    id: goalId,
    objective: config.objective,
    status: checkpoint?.status ?? "paused",
    phase: checkpoint?.phase ?? "init",
    cycle: checkpoint?.cycle ?? 0,
    milestonesDone: milestones.filter((m) => m.status === "done").length,
    milestonesTotal: milestones.length,
    targetMilestone: checkpoint?.targetMilestone,
    agentId: checkpoint?.agentId,
    updatedAt: checkpoint?.updatedAt ?? config.createdAt,
  };
};

const listGoalIds = async (cwd: string): Promise<string[]> => {
  const root = goalsRoot(cwd);
  try {
    const names = await fs.readdir(root);
    const ids: string[] = [];
    for (const name of names) {
      if (name === "registry.json") continue;
      const dir = path.join(root, name);
      const stat = await fs.stat(dir).catch(() => null);
      if (!stat?.isDirectory()) continue;
      const hasGoal = await fs
        .access(path.join(dir, "goal.json"))
        .then(() => true)
        .catch(() => false);
      if (hasGoal) ids.push(name);
    }
    return ids;
  } catch {
    return [];
  }
};

export class GoalsSync {
  readonly cwd: string;
  private sub: watcher.AsyncSubscription | null = null;
  onChange: (() => void) | null = null;

  constructor(cwd: string) {
    this.cwd = cwd;
  }

  async start(): Promise<void> {
    const root = goalsRoot(this.cwd);
    try {
      this.sub = await watcher.subscribe(root, () => this.onChange?.());
    } catch {
      setInterval(() => this.onChange?.(), 1500);
    }
  }

  async stop(): Promise<void> {
    await this.sub?.unsubscribe();
  }

  async loadRegistry(): Promise<GoalsRegistry> {
    const registryPath = path.join(goalsRoot(this.cwd), "registry.json");
    const registry =
      (await readJson(registryPath, decodeGoalsRegistry)) ?? {
        version: 1,
        goals: [],
      };

    const byId = new Map(registry.goals.map((g) => [g.id, g]));
    for (const goalId of await listGoalIds(this.cwd)) {
      if (byId.has(goalId)) continue;
      const entry = await entryFromDisk(this.cwd, goalId);
      if (entry) byId.set(goalId, entry);
    }

    const goals = [...byId.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return { ...registry, goals };
  }

  async loadGoal(goalId: string): Promise<GoalViewModel | null> {
    const registry = await this.loadRegistry();
    const entry = registry.goals.find((g) => g.id === goalId) ?? (await entryFromDisk(this.cwd, goalId));
    if (!entry) return null;

    const dir = path.join(goalsRoot(this.cwd), goalId);
    const config = await readJson(path.join(dir, "goal.json"), decodeGoalConfig);
    const checkpoint = await readJson(path.join(dir, "checkpoint.json"), decodeCheckpoint);
    const milestones = (await readJson(path.join(dir, "milestones.json"), decodeMilestonesFile))?.milestones ?? [];
    const tasksFile = await readJson(path.join(dir, "tasks.json"), decodeTasksFile);
    const criteria = await readJson(path.join(dir, "artifacts", "last-criteria.json"), decodeCriteriaResult);

    return {
      entry,
      config: config ?? undefined,
      checkpoint: checkpoint ?? undefined,
      globalPlan: await readText(path.join(dir, "global-plan.md")),
      cyclePlan: await readText(path.join(dir, "cycle-plan.md")),
      milestones,
      tasks: tasksFile?.userStories ?? [],
      targetMilestone: tasksFile?.targetMilestone ?? checkpoint?.targetMilestone,
      criteria,
    };
  }
}
