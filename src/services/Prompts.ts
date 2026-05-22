import type { GoalConfig } from "../domain/schemas.js";

export const globalPlanPrompt = (config: GoalConfig, goalDir: string): string =>
  `You are planning a long-horizon goal. Decompose the objective into milestones.

Objective:
${config.objective}

Write two artifacts under ${goalDir}:
1. \`${goalDir}/global-plan.md\` — narrative strategic plan
2. \`${goalDir}/milestones.json\` — JSON with milestones array; each milestone uses status one of: pending, in_progress, done, blocked (fields: id, title, status, dependsOn, acceptanceSummary)

Rules: 3–8 milestones; first eligible marked in_progress; do not shrink scope.`;

export const cyclePlanPrompt = (args: {
  config: GoalConfig;
  goalDir: string;
  globalPlan: string;
  milestonesJson: string;
  progress: string;
  stateBlock: string;
  cycle: number;
}): string =>
  `Plan the next executable slice only (cycle ${args.cycle}).

Objective: ${args.config.objective}

<global_plan>${args.globalPlan}</global_plan>
<milestones>${args.milestonesJson}</milestones>
<state_block>${args.stateBlock}</state_block>
<progress>${args.progress}</progress>

Write ${args.goalDir}/cycle-plan.md and ${args.goalDir}/tasks.json with:
- targetMilestone: milestone id for this cycle
- userStories: array of { id, title, description?, acceptanceCriteria: string[], priority: number, passes: false, notes? }`;

export const executePrompt = (args: {
  config: GoalConfig;
  goalDir: string;
  globalPlan: string;
  cyclePlan: string;
  tasksJson: string;
  stateBlock: string;
  targetMilestone?: string;
}): string =>
  `Implement the current cycle slice toward the objective.

<objective>${args.config.objective}</objective>
<target_milestone>${args.targetMilestone ?? ""}</target_milestone>
<global_plan>${args.globalPlan.slice(0, 2500)}</global_plan>
<cycle_plan>${args.cyclePlan}</cycle_plan>
<tasks>${args.tasksJson}</tasks>
<state_block>${args.stateBlock}</state_block>

Update tasks.json passes flags, append progress.txt. Call update_goal complete only when full objective is achieved.`;

export const extractJsonBlock = (text: string): unknown | null => {
  const match = text.match(/```json\s*([\s\S]*?)\s*```/i);
  if (!match?.[1]) return null;
  try {
    return JSON.parse(match[1].trim());
  } catch {
    return null;
  }
};
