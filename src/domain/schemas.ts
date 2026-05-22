import { Schema } from "effect";

export const GoalStatus = Schema.Literal(
  "active",
  "paused",
  "stopping",
  "complete",
  "blocked",
  "cancelled",
  "budget_limited",
);
export type GoalStatus = Schema.Schema.Type<typeof GoalStatus>;

export const Phase = Schema.Literal(
  "init",
  "globalPlanning",
  "cyclePlanning",
  "planReview",
  "executing",
  "evaluating",
  "updateGlobal",
);
export type Phase = Schema.Schema.Type<typeof Phase>;

export const MilestoneStatus = Schema.Literal("pending", "in_progress", "done", "blocked");
export type MilestoneStatus = Schema.Schema.Type<typeof MilestoneStatus>;

export const CriteriaSpec = Schema.Struct({
  shell: Schema.optional(Schema.Array(Schema.String)),
  files: Schema.optional(
    Schema.Array(
      Schema.Struct({
        path: Schema.String,
        exists: Schema.optional(Schema.Boolean),
      }),
    ),
  ),
  stories: Schema.optional(Schema.Struct({ requireAllPass: Schema.optional(Schema.Boolean) })),
  prompt: Schema.optional(Schema.String),
});
export type CriteriaSpec = Schema.Schema.Type<typeof CriteriaSpec>;

export const GoalConfig = Schema.Struct({
  version: Schema.Literal(1),
  id: Schema.String,
  objective: Schema.String,
  criteria: CriteriaSpec,
  tokenBudget: Schema.optional(Schema.Number),
  maxCycles: Schema.optional(Schema.Number),
  runtime: Schema.Literal("local", "cloud"),
  model: Schema.optional(Schema.String),
  createdAt: Schema.String,
});
export type GoalConfig = Schema.Schema.Type<typeof GoalConfig>;

export const InFlightRun = Schema.Struct({
  runId: Schema.String,
  startedAt: Schema.String,
  mode: Schema.Literal("plan", "agent"),
});

export const Checkpoint = Schema.Struct({
  version: Schema.Literal(1),
  status: GoalStatus,
  phase: Phase,
  nextPhase: Schema.optional(Phase),
  cycle: Schema.Number,
  targetMilestone: Schema.optional(Schema.String),
  agentId: Schema.optional(Schema.String),
  runtime: Schema.Literal("local", "cloud"),
  cwd: Schema.String,
  inFlight: Schema.optional(Schema.NullOr(InFlightRun)),
  lastCompletedPhase: Schema.optional(Phase),
  blockedStreak: Schema.optional(Schema.Number),
  tokensUsed: Schema.optional(Schema.Number),
  updatedAt: Schema.String,
});
export type Checkpoint = Schema.Schema.Type<typeof Checkpoint>;

export const Milestone = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  status: MilestoneStatus,
  dependsOn: Schema.Array(Schema.String),
  acceptanceSummary: Schema.String,
});

const MilestoneInput = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  status: Schema.String,
  dependsOn: Schema.optional(Schema.Array(Schema.String)),
  acceptanceSummary: Schema.optional(Schema.String),
});

export const MilestonesFile = Schema.Struct({
  milestones: Schema.Array(Milestone),
});
export type MilestonesFile = Schema.Schema.Type<typeof MilestonesFile>;

const MilestonesFileInput = Schema.Struct({
  milestones: Schema.Array(MilestoneInput),
});

const normalizeMilestoneStatus = (status: string): MilestoneStatus => {
  switch (status.trim().toLowerCase().replace(/-/g, "_")) {
    case "done":
    case "complete":
    case "completed":
      return "done";
    case "in_progress":
    case "inprogress":
    case "active":
    case "started":
      return "in_progress";
    case "blocked":
      return "blocked";
    default:
      return "pending";
  }
};

const normalizeMilestonesFile = (input: Schema.Schema.Type<typeof MilestonesFileInput>): MilestonesFile => ({
  milestones: input.milestones.map((milestone) => ({
    id: milestone.id,
    title: milestone.title,
    status: normalizeMilestoneStatus(milestone.status),
    dependsOn: milestone.dependsOn ?? [],
    acceptanceSummary: milestone.acceptanceSummary ?? "",
  })),
});

const MilestonesFileNormalized = Schema.transform(MilestonesFileInput, MilestonesFile, {
  decode: normalizeMilestonesFile,
  encode: (output) => output,
});

export const TaskStory = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  description: Schema.optional(Schema.String),
  acceptanceCriteria: Schema.Array(Schema.String),
  priority: Schema.Number,
  passes: Schema.Boolean,
  notes: Schema.optional(Schema.String),
});

const TaskStoryInput = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  description: Schema.optional(Schema.String),
  acceptanceCriteria: Schema.Array(Schema.String),
  priority: Schema.optional(Schema.Number),
  passes: Schema.optional(Schema.Boolean),
  notes: Schema.optional(Schema.String),
});

export const TasksFile = Schema.Struct({
  targetMilestone: Schema.String,
  userStories: Schema.Array(TaskStory),
});
export type TasksFile = Schema.Schema.Type<typeof TasksFile>;

const TasksFileInput = Schema.Struct({
  targetMilestone: Schema.String,
  userStories: Schema.Array(TaskStoryInput),
});

const normalizeTasksFile = (input: Schema.Schema.Type<typeof TasksFileInput>): TasksFile => ({
  targetMilestone: input.targetMilestone,
  userStories: input.userStories.map((story, index) => ({
    id: story.id,
    title: story.title,
    description: story.description,
    acceptanceCriteria: story.acceptanceCriteria,
    priority: story.priority ?? index + 1,
    passes: story.passes ?? false,
    notes: story.notes,
  })),
});

const TasksFileNormalized = Schema.transform(TasksFileInput, TasksFile, {
  decode: normalizeTasksFile,
  encode: (output) => output,
});

export const RegistryEntry = Schema.Struct({
  id: Schema.String,
  objective: Schema.String,
  status: GoalStatus,
  phase: Phase,
  cycle: Schema.Number,
  milestonesDone: Schema.Number,
  milestonesTotal: Schema.Number,
  targetMilestone: Schema.optional(Schema.String),
  agentId: Schema.optional(Schema.String),
  updatedAt: Schema.String,
});
export type RegistryEntry = Schema.Schema.Type<typeof RegistryEntry>;

export const GoalsRegistry = Schema.Struct({
  version: Schema.Literal(1),
  activeGoalId: Schema.optional(Schema.String),
  goals: Schema.Array(RegistryEntry),
});
export type GoalsRegistry = Schema.Schema.Type<typeof GoalsRegistry>;

export const CriteriaCheckResult = Schema.Struct({
  name: Schema.String,
  passed: Schema.Boolean,
  detail: Schema.optional(Schema.String),
});

export const CriteriaResult = Schema.Struct({
  passed: Schema.Boolean,
  checks: Schema.Array(CriteriaCheckResult),
  ranAt: Schema.String,
});
export type CriteriaResult = Schema.Schema.Type<typeof CriteriaResult>;

export const GoalRunResult = Schema.Struct({
  status: Schema.Literal("complete", "blocked", "budget_limited", "max_cycles", "cancelled", "paused"),
  goalId: Schema.String,
  cycle: Schema.Number,
});
export type GoalRunResult = Schema.Schema.Type<typeof GoalRunResult>;

export const decodeGoalConfig = Schema.decodeUnknown(GoalConfig);
export const decodeCheckpoint = Schema.decodeUnknown(Checkpoint);
export const decodeGoalsRegistry = Schema.decodeUnknown(GoalsRegistry);
export const decodeMilestonesFile = Schema.decodeUnknown(MilestonesFileNormalized);
export const decodeTasksFile = Schema.decodeUnknown(TasksFileNormalized);
export const decodeCriteriaResult = Schema.decodeUnknown(CriteriaResult);
