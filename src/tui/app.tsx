/** @jsxImportSource @opentui/solid */
import { render } from "@opentui/solid";
import { createCliRenderer } from "@opentui/core";
import { createSignal, createEffect, onCleanup, Show, For } from "solid-js";
import { GoalsSync, type GoalViewModel } from "./goals-sync.js";
import type { GoalsRegistry } from "../domain/schemas.js";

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

function App(props: { cwd: string }) {
  const sync = new GoalsSync(props.cwd);
  const [registry, setRegistry] = createSignal<GoalsRegistry>({ version: 1, goals: [] });
  const [activeId, setActiveId] = createSignal<string | undefined>();
  const [view, setView] = createSignal<GoalViewModel | null>(null);
  const [mode, setMode] = createSignal<"list" | "dashboard">("list");

  createEffect(() => {
    sync.onChange = () => void refresh();
  });

  onCleanup(() => {
    void sync.stop();
  });

  async function refresh() {
    const reg = await sync.loadRegistry();
    setRegistry(reg);
    const id = activeId() ?? reg.activeGoalId ?? reg.goals[0]?.id;
    if (id) {
      setActiveId(id);
      setView(await sync.loadGoal(id));
      setMode("dashboard");
    }
  }

  void sync.start().then(refresh);

  return (
    <box flexDirection="column" width="100%" height="100%" padding={1}>
      <box flexDirection="row" flexShrink={0} marginBottom={1}>
        <text>
          <b>OpenGoal</b>
          {" — "}
          {props.cwd}
        </text>
      </box>
      <Show when={mode() === "list"}>
        <box flexDirection="column" flexGrow={1}>
          <text marginBottom={1}>
            <b>Goals</b>
          </text>
          <For each={registry().goals}>
            {(g) => (
              <box flexDirection="row">
                <text>
                  {g.id} | {g.status} | cycle {g.cycle} | {g.milestonesDone}/{g.milestonesTotal} | {g.objective.slice(0, 48)}
                </text>
              </box>
            )}
          </For>
          <Show when={registry().goals.length === 0}>
            <text fg="#888">No goals yet. Run: opengoal new "your objective"</text>
          </Show>
          <Show when={registry().goals.length > 0}>
            <text marginTop={1} fg="#888">Showing dashboard for active goal. Use: opengoal switch &lt;id&gt;</text>
          </Show>
        </box>
      </Show>
      <Show when={mode() === "dashboard" && view()}>
        {(v) => (
          <box flexDirection="column" flexGrow={1} minHeight={0}>
            <box flexDirection="row" flexShrink={0} marginBottom={1}>
              <text>
                <b>{v().entry.objective.slice(0, 60)}</b> | {v().entry.status} | cycle {v().entry.cycle} |{" "}
                {v().checkpoint?.phase ?? "?"}
              </text>
            </box>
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
                  <text>{v().globalPlan || "(empty — run opengoal run)"}</text>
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
                    Criteria: {c().passed ? "PASS" : "FAIL"} ({c().checks.filter((x: { passed: boolean }) => !x.passed).length} failed)
                  </text>
                )}
              </Show>
            </box>
          </box>
        )}
      </Show>
      <box flexDirection="row" flexShrink={0} marginTop={1}>
        <text fg="#888">l list | g goal list | r run | p pause | s resume | q quit</text>
      </box>
    </box>
  );
}

export async function runTui(opts: { cwd: string }): Promise<void> {
  const renderer = await createCliRenderer({});
  renderer.start();
  await render(() => <App cwd={opts.cwd} />, renderer);
}
