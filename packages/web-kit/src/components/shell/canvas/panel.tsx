"use client";

import type { ShellState } from "../state";
import { artifactCss } from "../styles/artifact";
import { WorkAreaTabs } from "./tabs";
import { Icon } from "../common/icons";
import { SidebarRightIcon } from "@hugeicons/core-free-icons";
import { WorkAreaBody } from "./body";

export function renderCanvas(shell: ShellState) {
  const { ws, paneOpen, setPaneOpen } = shell.canvas;
  const { panelTitle } = shell.options;
  const { overlay } = shell.sidebar;
  return (
    <>
      {" "}
      {ws && (
        <aside
          className="ui-as-panel"
          aria-label={panelTitle}
          data-ws=""
          inert={!paneOpen || overlay === "side"}
        >
          <style href="ui-app-shell-artifacts" precedence="default">
            {artifactCss}
          </style>
          <header className="ui-as-panel__head">
            <WorkAreaTabs ws={ws} label={panelTitle} />
            <button
              className="ui-as-icon-btn"
              type="button"
              aria-label={`Close ${panelTitle.toLowerCase()}`}
              onClick={() => setPaneOpen(false)}
            >
              <Icon icon={SidebarRightIcon} size={16} />
            </button>
          </header>
          <div className="ui-as-panel__body">
            <WorkAreaBody ws={ws} />
          </div>
        </aside>
      )}
    </>
  );
}
