"use client";

import type { FolderState } from "./state";
import { isFolder, kindOf, sizeText, type Entry, whenText } from "./entries";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { fileGlyph } from "../canvas/glyphs";

function onRenameKey(shell: FolderState, e: Entry, ev: ReactKeyboardEvent<HTMLInputElement>) {
  const { rename, renameOnce } = shell.renameActions;
  const { setRenaming } = shell.userState;
  const { listRef } = shell.pathState;
  ev.stopPropagation();
  if (ev.key === "Enter") {
    ev.preventDefault();
    rename(e.name, ev.currentTarget.value);
  } else if (ev.key === "Escape") {
    ev.preventDefault();
    renameOnce.current = null;
    setRenaming(null);
    listRef.current?.focus({ preventScroll: true });
  }
}

function renderRenameInput(shell: FolderState, e: Entry, folder: boolean) {
  const { renameOnce, rename } = shell.renameActions;
  const { renaming } = shell.userState;

  return (
    <input
      className="ui-asw-fd__rename"
      defaultValue={e.name}
      aria-label={`Rename ${e.name}`}
      spellCheck={false}
      autoFocus
      onFocus={(ev) =>
        (renameOnce.current = e.name) &&
        ev.currentTarget.setSelectionRange(
          0,
          folder || e.name.lastIndexOf(".") <= 0 ? e.name.length : e.name.lastIndexOf("."),
        )
      }
      onPointerDown={(ev) => ev.stopPropagation()}
      onDoubleClick={(ev) => ev.stopPropagation()}
      onKeyDown={(ev) => onRenameKey(shell, e, ev)}
      onBlur={(ev) => renaming === e.name && rename(e.name, ev.currentTarget.value)}
    />
  );
}

function renderEntryLabel(shell: FolderState, e: Entry, folder: boolean) {
  const { renaming } = shell.userState;

  return (
    <span className="ui-asw-fd__name">
      {fileGlyph(folder ? "" : e.name)}
      {renaming === e.name ? (
        renderRenameInput(shell, e, folder)
      ) : (
        <span dir="auto" title={e.name}>
          {e.name}
        </span>
      )}
    </span>
  );
}

export function renderEntry(shell: FolderState, e: Entry) {
  const { inside } = shell.files;
  const { optId } = shell.visible;
  const { sel, cur, now } = shell.userState;
  const { view } = shell.pathState;
  const { showDate, shortDate } = shell.sorting;
  const { pick } = shell.selection;
  const { open } = shell.routing;
  const folder = isFolder(e);
  const sub = folder ? inside(e) : undefined;
  return (
    <div
      key={e.name}
      id={optId(e.name)}
      role="option"
      aria-selected={sel.includes(e.name)}
      aria-label={`${e.name}, ${kindOf(e)}${folder ? "" : `, ${sizeText(e)}`}`}
      className={view === "list" ? "ui-asw-fd__row" : "ui-asw-fd__tile"}
      data-cur={cur === e.name || undefined}
      data-date={showDate || undefined}
      onPointerDown={(ev) => {
        if (ev.button !== 0) return;
        pick(e.name, ev);
      }}
      onDoubleClick={() => open(e)}
    >
      {renderEntryLabel(shell, e, folder)}
      {view === "list" && <span className="ui-asw-fd__meta">{sizeText(e, sub?.length)}</span>}
      {view === "list" && showDate && (
        <span className="ui-asw-fd__meta">{whenText(e.modified, now, shortDate)}</span>
      )}
    </div>
  );
}
