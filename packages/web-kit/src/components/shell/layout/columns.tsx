"use client";

import type { ShellState } from "../state";
import { Resizer } from "./resizer";

export function renderMain(shell: ShellState) {
  const { sideHidden, rail, overlay } = shell.sidebar;
  const { narrow, setResizing, root } = shell.drawerState;
  const { sideW, side, setSideW, paneW, pane, setPaneW } = shell.sizes;
  const { children, panelTitle } = shell.options;
  const { ws, paneOpen } = shell.canvas;
  return (
    <>
      {" "}
      {!sideHidden && !narrow && !rail && (
        <Resizer
          edge="left"
          label="Resize sidebar"
          value={sideW}
          {...side}
          onChange={setSideW}
          onDrag={setResizing}
          root={root}
        />
      )}
      <main className="ui-as-main" inert={!!overlay}>
        {children}
      </main>
      {ws && paneOpen && !narrow && (
        <Resizer
          edge="right"
          label={`Resize ${panelTitle.toLowerCase()}`}
          value={paneW}
          {...pane}
          onChange={setPaneW}
          onDrag={setResizing}
          root={root}
        />
      )}
    </>
  );
}
