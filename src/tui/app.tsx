/** @jsxImportSource @opentui/solid */
import { render, useRenderer } from "@opentui/solid";
import { createCliRenderer, type KeyEvent } from "@opentui/core";
import { createSignal, createEffect, onCleanup, onMount, Show } from "solid-js";
import { GoalsSync, type GoalViewModel } from "./goals-sync.js";
import type { GoalsRegistry } from "../domain/schemas.js";
import type { FocusedPane } from "./layout.js";
import { createGoal, deleteGoal, pauseGoal, resumeGoal, switchGoal } from "./actions.js";
import { GoalSidebar, type SidebarField } from "./components/goal-sidebar.js";
import { Dashboard } from "./components/dashboard.js";
import { SessionEmpty } from "./components/session-empty.js";
import { Footer } from "./components/footer.js";
import { theme } from "./theme.js";

const SIDEBAR_WIDTH = 38;

function App(props: { cwd: string }) {
  const renderer = useRenderer();
  const sync = new GoalsSync(props.cwd);
  const [registry, setRegistry] = createSignal<GoalsRegistry>({ version: 1, goals: [] });
  const [selectedId, setSelectedId] = createSignal<string | undefined>();
  const [view, setView] = createSignal<GoalViewModel | null>(null);
  const [pane, setPane] = createSignal<FocusedPane>("sidebar");
  const [sidebarField, setSidebarField] = createSignal<SidebarField>("list");
  const [busy, setBusy] = createSignal(false);
  const [running, setRunning] = createSignal(false);
  const [toast, setToast] = createSignal<string | null>(null);
  const [pendingDelete, setPendingDelete] = createSignal<string | null>(null);

  createEffect(() => {
    sync.onChange = () => void refresh();
  });

  onCleanup(() => {
    void sync.stop();
  });

  async function refresh() {
    const reg = await sync.loadRegistry();
    setRegistry(reg);
    const id = selectedId() ?? reg.activeGoalId;
    if (id) {
      setSelectedId(id);
      setView(await sync.loadGoal(id));
    } else {
      setView(null);
    }
  }

  async function selectGoal(goalId: string) {
    setSelectedId(goalId);
    setView(await sync.loadGoal(goalId));
    await switchGoal(goalId);
    await refresh();
  }

  async function handleCreate(objective: string) {
    setBusy(true);
    setToast(null);
    try {
      const goalId = await createGoal(objective);
      await selectGoal(goalId);
      setPane("main");
      setToast(`Created ${goalId}`);
    } catch (error) {
      setToast(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  function startRun(goalId: string) {
    if (running()) return;
    setRunning(true);
    setToast("Running…");
    void resumeGoal(goalId)
      .then((result) => setToast(`Finished: ${result.status}`))
      .catch((error) => setToast(error instanceof Error ? error.message : String(error)))
      .finally(() => {
        setRunning(false);
        void refresh();
      });
  }

  async function handleDelete(goalId: string) {
    if (running()) {
      setToast("Cannot delete while a goal is running");
      return;
    }
    try {
      await deleteGoal(goalId);
      if (selectedId() === goalId) {
        setSelectedId(undefined);
        setView(null);
      }
      setPendingDelete(null);
      setToast(`Deleted ${goalId}`);
      await refresh();
    } catch (error) {
      setPendingDelete(null);
      setToast(error instanceof Error ? error.message : String(error));
    }
  }

  function requestDelete(goalId: string) {
    if (pendingDelete() === goalId) {
      void handleDelete(goalId);
      return;
    }
    setPendingDelete(goalId);
    setToast(`Press d again to delete ${goalId}`);
  }

  async function handlePause(goalId: string) {
    try {
      await pauseGoal(goalId);
      setToast(`Pause requested`);
      await refresh();
    } catch (error) {
      setToast(error instanceof Error ? error.message : String(error));
    }
  }

  onMount(() => {
    const onKey = (key: KeyEvent) => {
      if (key.eventType === "release") return;

      const name = key.name;

      if (name === "c" && key.ctrl) {
        key.preventDefault();
        key.stopPropagation();
        renderer.stop();
        return;
      }

      if (name === "tab") {
        key.preventDefault();
        key.stopPropagation();
        setPane((current) => {
          const next = current === "sidebar" ? "main" : "sidebar";
          if (next === "sidebar") setSidebarField("list");
          return next;
        });
        return;
      }

      if (pane() === "sidebar") {
        const field = sidebarField();
        if (name === "/" && field !== "filter") {
          key.preventDefault();
          key.stopPropagation();
          setSidebarField("filter");
          return;
        }
        if (name === "n" && field !== "new") {
          key.preventDefault();
          key.stopPropagation();
          setSidebarField("new");
          return;
        }
        if (name === "escape") {
          if (field !== "list") {
            key.preventDefault();
            key.stopPropagation();
            setSidebarField("list");
            return;
          }
          if (pendingDelete()) {
            key.preventDefault();
            key.stopPropagation();
            setPendingDelete(null);
            setToast(null);
            return;
          }
        }
        if (field === "list") {
          const id = selectedId();
          if (name === "d" && id) {
            key.preventDefault();
            key.stopPropagation();
            requestDelete(id);
            return;
          }
        }
        return;
      }

      const id = selectedId();
      if (name === "q") {
        key.preventDefault();
        key.stopPropagation();
        renderer.stop();
        return;
      }
      if (!id) return;
      if (name === "d") {
        key.preventDefault();
        key.stopPropagation();
        requestDelete(id);
        return;
      }
      if (name === "r") startRun(id);
      if (name === "p") void handlePause(id);
    };

    renderer._internalKeyInput.onInternal("keypress", onKey);
    onCleanup(() => {
      renderer._internalKeyInput.offInternal("keypress", onKey);
    });
  });

  void sync.start().then(refresh);

  const sidebarTitle = () => (pane() === "sidebar" ? "▸ Goals" : "Goals");
  const sessionTitle = () => (pane() === "main" ? "▸ Session" : "Session");

  return (
    <box flexDirection="column" width="100%" height="100%" padding={1}>
      <box flexDirection="row" flexShrink={0} marginBottom={1}>
        <text>
          <b>OpenGoal</b>
          {" · "}
          {props.cwd}
        </text>
      </box>
      <box flexDirection="row" flexGrow={1} minHeight={0} gap={1}>
        <box flexDirection="column" width={SIDEBAR_WIDTH} flexShrink={0} border title={sidebarTitle()}>
          <GoalSidebar
            goals={registry().goals}
            selectedId={selectedId()}
            activeId={registry().activeGoalId}
            deletePendingId={pendingDelete() ?? undefined}
            paneFocused={pane() === "sidebar"}
            field={sidebarField()}
            busy={busy()}
            onSelect={(goalId) => void selectGoal(goalId)}
            onCreate={(objective) => void handleCreate(objective)}
          />
        </box>
        <box flexDirection="column" flexGrow={1} minHeight={0} border title={sessionTitle()}>
          <Show when={view()} fallback={<SessionEmpty />}>
            {(v) => <Dashboard view={v()} running={running()} paneFocused={pane() === "main"} />}
          </Show>
        </box>
      </box>
      <Show when={toast()}>
        <text fg={(toast() ?? "").startsWith("Finished") ? theme.success : theme.muted}>{toast()}</text>
      </Show>
      <Footer
        pane={pane()}
        sidebarField={sidebarField()}
        running={running()}
        hasSelection={Boolean(selectedId())}
        pendingDelete={Boolean(pendingDelete())}
      />
    </box>
  );
}

export async function runTui(opts: { cwd: string }): Promise<void> {
  const renderer = await createCliRenderer({});
  renderer.start();
  await render(() => <App cwd={opts.cwd} />, renderer);
}
