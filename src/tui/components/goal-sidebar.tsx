/** @jsxImportSource @opentui/solid */
import { createMemo, createSignal, Show, createEffect, on } from "solid-js";
import type { RegistryEntry } from "../../domain/schemas.js";
import { theme } from "../theme.js";

export type SidebarField = "list" | "filter" | "new";

export function GoalSidebar(props: {
  goals: ReadonlyArray<RegistryEntry>;
  selectedId?: string;
  activeId?: string;
  deletePendingId?: string;
  paneFocused: boolean;
  field: SidebarField;
  busy: boolean;
  onSelect: (goalId: string) => void;
  onCreate: (objective: string) => void;
}) {
  const [filter, setFilter] = createSignal("");
  const [newGoal, setNewGoal] = createSignal("");

  createEffect(
    on(
      () => props.field,
      (field, prev) => {
        if (field === "new" && prev !== "new") setNewGoal("");
        if (field === "filter" && prev !== "filter") setFilter("");
      },
    ),
  );

  const sorted = createMemo(() => [...props.goals].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));

  const filtered = createMemo(() => {
    const needle = filter().trim().toLowerCase();
    if (!needle) return sorted();
    return sorted().filter(
      (g) =>
        g.id.toLowerCase().includes(needle) ||
        g.objective.toLowerCase().includes(needle) ||
        g.status.toLowerCase().includes(needle),
    );
  });

  const options = createMemo(() =>
    filtered().map((g) => {
      const selected = g.id === props.selectedId ? "▸" : " ";
      const active = g.id === props.activeId ? "●" : " ";
      const pending = g.id === props.deletePendingId ? "!" : " ";
      return {
        name: `${selected}${active}${pending} ${g.id}`,
        description: `${g.status} · c${g.cycle} · ${g.milestonesDone}/${g.milestonesTotal}`,
        value: g.id,
      };
    }),
  );

  const submitNew = () => {
    const value = newGoal().trim();
    if (!value || props.busy) return;
    props.onCreate(value);
    setNewGoal("");
  };

  const filterFocused = () => props.paneFocused && props.field === "filter";
  const listFocused = () => props.paneFocused && props.field === "list";
  const newFocused = () => props.paneFocused && props.field === "new";

  return (
    <box flexDirection="column" flexGrow={1} minHeight={0} padding={1}>
      <box height={3} marginBottom={1} flexShrink={0}>
        <input focused={filterFocused()} placeholder="/ search" onInput={setFilter} onSubmit={() => {}} />
      </box>
      <Show
        when={options().length > 0}
        fallback={
          <box flexGrow={1}>
            <text fg={theme.muted}>{props.goals.length === 0 ? "No goals yet." : "No matches."}</text>
          </box>
        }
      >
        <select
          flexGrow={1}
          focused={listFocused()}
          showDescription
          options={options()}
          onChange={(_index, option) => {
            if (option?.value) props.onSelect(String(option.value));
          }}
        />
      </Show>
      <box height={3} marginTop={1} flexShrink={0}>
        <input
          focused={newFocused()}
          placeholder="New goal…"
          onInput={setNewGoal}
          onSubmit={submitNew}
        />
      </box>
      <Show when={props.busy}>
        <text fg={theme.accent} marginTop={1}>
          Creating…
        </text>
      </Show>
    </box>
  );
}
