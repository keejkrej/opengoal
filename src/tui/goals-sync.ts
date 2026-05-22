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
    return (
      (await readJson(registryPath, decodeGoalsRegistry)) ?? {
        version: 1,
        goals: [],
      }
    );
  }

  async loadGoal(goalId: string): Promise<GoalViewModel | null> {
    const registry = await this.loadRegistry();
    const entry = registry.goals.find((g) => g.id === goalId);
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
