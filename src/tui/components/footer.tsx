/** @jsxImportSource @opentui/solid */
import { theme } from "../theme.js";
import type { FocusedPane } from "../layout.js";
import type { SidebarField } from "./goal-sidebar.js";

export function Footer(props: {
  pane: FocusedPane;
  sidebarField: SidebarField;
  running: boolean;
  hasSelection: boolean;
  pendingDelete: boolean;
}) {
  const hints = () => {
    if (props.pendingDelete) {
      return "d confirm delete · esc cancel";
    }
    if (props.pane === "sidebar") {
      switch (props.sidebarField) {
        case "filter":
          return "sidebar · / search · tab → session · n new goal · ↑↓ list";
        case "new":
          return "sidebar · enter create · tab → session · esc → list";
        default:
          return "sidebar · ↑↓ select · d delete · / search · n new · tab → session";
      }
    }
    if (!props.hasSelection) {
      return "session · tab → sidebar · q quit";
    }
    return props.running
      ? "session · r running · p pause · tab → sidebar · q quit"
      : "session · r run · p pause · d delete · tab → sidebar · q quit";
  };

  return (
    <box flexDirection="row" flexShrink={0} marginTop={1}>
      <text fg={props.pendingDelete ? theme.error : theme.muted}>{hints()}</text>
    </box>
  );
}
