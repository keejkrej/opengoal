/** @jsxImportSource @opentui/solid */
import { For, Show } from "solid-js";
import type { GoalViewModel } from "../goals-sync.js";
import { theme } from "../theme.js";

function milestoneIcon(status: string): string {
  switch (status) {
    case "done":
      return "✓";
    case "in_progress":
      return "●";
    case "blocked":
      return "!";
    default:
      return "○";
  }
}

export function Dashboard(props: { view: GoalViewModel; running: boolean; paneFocused: boolean }) {
  const v = () => props.view;

  return (
    <box flexDirection="column" flexGrow={1} minHeight={0}>
      <box flexDirection="row" flexShrink={0} marginBottom={1}>
        <text>
          <b>{v().entry.objective.slice(0, 60)}</b> · {v().entry.status} · cycle {v().entry.cycle} ·{" "}
          {v().checkpoint?.phase ?? "?"}
        </text>
      </box>
      <Show when={props.running}>
        <text fg={theme.accent} marginBottom={1}>
          Agent running — updates sync automatically
        </text>
      </Show>
      <Show when={props.paneFocused && !props.running}>
        <text fg={theme.muted} marginBottom={1}>
          r run · p pause
        </text>
      </Show>
      <box flexDirection="row" flexGrow={1} minHeight={0}>
        <box width="35%" flexDirection="column" paddingRight={1}>
          <text>
            <b>Milestones</b>
          </text>
          <scrollbox flexGrow={1}>
            <For each={v().milestones}>
              {(m) => (
                <text>
                  {milestoneIcon(m.status)} {m.id} {m.title}
                  {m.id === v().targetMilestone ? " ← target" : ""}
                </text>
              )}
            </For>
          </scrollbox>
        </box>
        <box width="65%" flexDirection="column" minHeight={0}>
          <text>
            <b>Global plan</b>
          </text>
          <scrollbox flexGrow={1} marginBottom={1}>
            <text>{v().globalPlan || "(empty — press r to run)"}</text>
          </scrollbox>
          <text>
            <b>Current cycle</b>
          </text>
          <scrollbox height={6}>
            <text>{v().cyclePlan || "(empty)"}</text>
          </scrollbox>
        </box>
      </box>
      <box flexDirection="column" flexShrink={0} marginTop={1}>
        <text>
          <b>Tasks</b>
        </text>
        <For each={v().tasks}>
          {(t) => (
            <text>
              [{t.passes ? "x" : " "}] {t.id} {t.title}
            </text>
          )}
        </For>
        <Show when={v().criteria}>
          {(c) => (
            <text>
              Criteria: {c().passed ? "PASS" : "FAIL"} ({c().checks.filter((x) => !x.passed).length} failed)
            </text>
          )}
        </Show>
      </box>
    </box>
  );
}
