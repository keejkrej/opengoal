# OpenGoal

Effect-native long-horizon goal orchestrator for Cursor agents. OpenGoal wraps `@cursor/sdk` with a plan/execute/evaluate loop, file-backed checkpoints, and an OpenTUI dashboard.

## Stack

Built on [Effect](https://effect.website/) using:

- **Schema** — typed goal artifacts (`goal.json`, `checkpoint.json`, milestones, tasks)
- **Layer / Context.Tag** — dependency injection for store, lock, agent, criteria, orchestrator
- **Config** — `CURSOR_API_KEY`, `OPENGOAL_MODEL`, `OPENGOAL_MAX_CYCLES`
- **@effect/cli** — CLI command tree
- **@effect/platform** — FileSystem, Path, Command (criteria shell checks)
- **Tagged errors** — `GoalNotFoundError`, `StoreError`, `AgentServiceError`, …
- **Streams** — goal event stream from `events.ndjson`
- **@effect/opentelemetry** — optional tracing (`OPENGOAL_OTEL=1`)

## Install

```bash
npm install
npm run build
```

## Usage

```bash
export CURSOR_API_KEY=...   # required for run/resume

opengoal                          # TUI (default)
opengoal new "Add auth to the API" --criteria templates/criteria.example.json
opengoal list
opengoal switch <goalId>
opengoal run [--interactive] [--replan-global]
opengoal resume
opengoal pause
opengoal status
```

## Goal layout

Each goal lives under `.goals/<goalId>/`:

| File | Purpose |
|------|---------|
| `goal.json` | Objective, criteria, model |
| `checkpoint.json` | Phase, cycle, agentId — resume source of truth |
| `global-plan.md` | Durable strategy |
| `milestones.json` | Milestone tree |
| `cycle-plan.md` | Current cycle plan |
| `tasks.json` | Executable user stories |
| `progress.txt` | Append-only progress log |
| `state-block.md` | Re-injected context each cycle |

Registry index: `.goals/registry.json`

## Loop

```
globalPlanning → cyclePlanning → [planReview] → executing → evaluating → cyclePlanning …
```

One durable Cursor agent per goal. MCP tools (`get_goal`, `update_goal`) let the agent mark completion or blocked state.

## Development

```bash
npm run dev -- list          # tsx — recommended for TUI
npm run typecheck
```

The compiled `node dist/main.js` CLI works for all headless commands. The OpenTUI dashboard is best run via `npm run dev` (tsx) until a bundled TUI build is added.

Optional OpenTelemetry:

```bash
OPENGOAL_OTEL=1 opengoal run
```
