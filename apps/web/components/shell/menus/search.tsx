"use client";

import type { ShellState } from "../state";
import { CommandMenu } from "@/components/aui/command-menu-clean";

export function renderSearch(shell: ShellState) {
  const { search, closeSearch, commandGroups } = shell.commands;
  const { go } = shell.sidebar;
  return (
    <>
      {" "}
      {search && (
        <div
          className="ui-as-cmd"
          role="dialog"
          aria-modal="true"
          aria-label="Search"
          onPointerDown={(e) => e.target === e.currentTarget && closeSearch()}
        >
          <CommandMenu
            groups={commandGroups}
            autoFocus
            onClose={closeSearch}
            onRun={(id) => {
              closeSearch();
              if (id.startsWith("go:")) go(id.split(":").slice(2).join(":"));
            }}
          />
        </div>
      )}
    </>
  );
}
