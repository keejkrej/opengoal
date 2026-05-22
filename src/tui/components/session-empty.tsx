/** @jsxImportSource @opentui/solid */
import { theme } from "../theme.js";

export function SessionEmpty() {
  return (
    <box flexDirection="column" flexGrow={1} justifyContent="center" alignItems="center" padding={2}>
      <text fg={theme.muted}>Select a goal on the left</text>
      <text fg={theme.muted} marginTop={1}>
        Tab to focus sidebar · n new · / search
      </text>
    </box>
  );
}
