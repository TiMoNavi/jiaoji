"use client";

import type { SheetState } from "./state";
import { onGridKey } from "./keys";
import { renderColWidths, renderColumnNames } from "./head";
import { renderGridCell } from "./cell";

function onGridContext(shell: SheetState, e: React.MouseEvent<HTMLTableElement>) {
  const { commitEdit } = shell.draft;
  const { grid } = shell.tableState;
  const { ctx } = shell.context;
  // The field you type in keeps the browser's own menu – spelling, emoji
  if ((e.target as HTMLElement).closest("input")) return;
  e.preventDefault();
  commitEdit(0, 0, false);
  grid.current?.focus({ preventScroll: true });
  ctx.open(e.clientX, e.clientY, "cells", grid.current);
}

function copyToClipboard(
  shell: SheetState,
  e: React.ClipboardEvent<HTMLTableElement>,
  cut: boolean,
) {
  const { grid } = shell.tableState;
  const { clipDone, clip } = shell.pointerState;
  const { copyText } = shell.copy;
  if (e.target !== grid.current) return;
  e.preventDefault();
  clipDone.current = true;
  try {
    e.clipboardData.setData("text/plain", clip.current?.text ?? copyText(cut));
  } catch {
    /* the internal clipboard still has it */
  }
}

function pasteFromClipboard(shell: SheetState, e: React.ClipboardEvent<HTMLTableElement>) {
  const { grid } = shell.tableState;
  const { clipDone, clip } = shell.pointerState;
  const { pasteText } = shell.paste;
  if (e.target !== grid.current) return;
  e.preventDefault();
  clipDone.current = true;
  let text = "";
  try {
    text = e.clipboardData.getData("text/plain");
  } catch {
    text = clip.current?.text ?? "";
  }
  pasteText(text || clip.current?.text || "");
}

export function renderGrid(shell: SheetState) {
  const { grid, sel } = shell.tableState;
  const { name } = shell.options;
  const { R, C, cellId } = shell.cells;
  const { total } = shell.summary;

  return (
    <table
      ref={grid}
      className="ui-asw-sh__grid"
      role="grid"
      tabIndex={0}
      aria-label={`${name}, sheet`}
      aria-multiselectable="true"
      aria-rowcount={R + 1}
      aria-colcount={C + 1}
      aria-activedescendant={cellId(sel.r, sel.c)}
      style={{ width: `max(100%, ${total}px)` }}
      onKeyDown={(e) => onGridKey(shell, e)}
      onContextMenu={(e) => onGridContext(shell, e)}
      onCopy={(e) => copyToClipboard(shell, e, false)}
      onCut={(e) => copyToClipboard(shell, e, true)}
      onPaste={(e) => pasteFromClipboard(shell, e)}
    >
      {renderColWidths(shell)}
      {renderColumnNames(shell)}
      <tbody>{Array.from({ length: R }, (_, r) => renderGridRow(shell, r))}</tbody>
    </table>
  );
}

function renderGridRow(shell: SheetState, r: number) {
  const { b, C } = shell.cells;
  const { pointRow } = shell.ranges;
  const { within } = shell.context;
  const { setSel } = shell.tableState;
  const { drag } = shell.pointerState;
  return (
    <tr key={r} role="row" aria-rowindex={r + 2}>
      <th
        className="ui-asw-sh__row ui-asw-num"
        role="rowheader"
        aria-label={`Row ${r + 1}`}
        data-on={(r >= b.r1 && r <= b.r2) || undefined}
        onPointerDown={(e) => pointRow(r, e)}
        onContextMenu={() =>
          !within(r, 0) || b.c1 !== 0 || b.c2 !== C - 1
            ? setSel({ r, c: 0, r2: r, c2: C - 1 })
            : undefined
        }
        onPointerEnter={() => drag.current === "rows" && setSel((s) => ({ ...s, r2: r }))}
      >
        {r + 1}
      </th>
      {Array.from({ length: C }, (_, c) => renderGridCell(shell, r, c))}
      <td className="ui-asw-sh__pad" aria-hidden="true" />
    </tr>
  );
}

export function renderHandles(shell: SheetState) {
  const { many } = shell.readout;
  const { boxes } = shell.position;
  const { ring, fillBox } = shell.outlines;
  const { commitEdit } = shell.draft;
  const { drag } = shell.pointerState;
  const { grid } = shell.tableState;
  return (
    <>
      {" "}
      {many && (
        <div
          className="ui-asw-sh__ring ui-asw-sh__ring--cell"
          style={boxes?.cell}
          aria-hidden="true"
        />
      )}
      <div
        className="ui-asw-sh__ring"
        data-range={many || undefined}
        style={ring}
        aria-hidden="true"
      >
        <span
          className="ui-asw-sh__handle"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            commitEdit(0, 0, false);
            drag.current = "fill";
            grid.current?.focus({ preventScroll: true });
          }}
        />
      </div>
      {fillBox && <div className="ui-asw-sh__fill" style={fillBox} aria-hidden="true" />}
    </>
  );
}
