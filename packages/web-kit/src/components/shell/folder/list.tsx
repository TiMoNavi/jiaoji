"use client";

import type { FolderState } from "./state";
import { onListKey } from "./keys";
import { renderEntry } from "./entry";

export function showFolderMenu(shell: FolderState, e: React.MouseEvent<HTMLDivElement>) {
  const { names } = shell.visible;
  const { sel, setSel, anchor, setCur } = shell.userState;
  const { listRef } = shell.pathState;
  const { ctx } = shell.context;
  if ((e.target as HTMLElement).closest("input")) return;
  e.preventDefault();
  if ((e.target as HTMLElement).closest(".ui-asw-ql")) return;
  const row = (e.target as HTMLElement).closest<HTMLElement>("[role='option']");
  const n = row ? names[Number(row.id.split("-").pop())] : undefined;
  if (n && !sel.includes(n)) {
    setSel([n]);
    anchor.current = n;
  }
  if (n) setCur(n);
  else {
    setSel([]);
    setCur(null);
  }
  listRef.current?.focus({ preventScroll: true });
  ctx.open(e.clientX, e.clientY, n ? "item" : "space", listRef.current);
}

export function renderFolderList(shell: FolderState) {
  const { listRef, uid, view } = shell.pathState;
  const { crumbs, count } = shell.headings;
  const { cur, setCur, setSel } = shell.userState;
  const { names, optId, items } = shell.visible;

  return (
    <div
      ref={listRef}
      id={`${uid}-list`}
      className={view === "list" ? "ui-asw-fd__list" : "ui-asw-fd__grid"}
      role="listbox"
      tabIndex={0}
      aria-label={`${crumbs[crumbs.length - 1]}, ${count === 1 ? "1 item" : `${count} items`}`}
      aria-multiselectable="true"
      aria-orientation={view === "icons" ? "horizontal" : "vertical"}
      aria-activedescendant={cur && names.includes(cur) ? optId(cur) : undefined}
      onKeyDown={(e) => onListKey(shell, e)}
      onFocus={() => !cur && names[0] && setCur(names[0])}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          setSel([]);
          setCur(null);
        }
      }}
    >
      {items.map((entry) => renderEntry(shell, entry))}
    </div>
  );
}
