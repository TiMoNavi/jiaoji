"use client";

import type { SheetState } from "./state";
import { cellName, isErr } from "./model";
import type { PointerEvent as ReactPointerEvent } from "react";
import { shown } from "./cells";

function renderCellEditor(shell: SheetState, r: number, c: number) {
  const { edit, setEdit } = shell.editState;
  const { cellInput, barInput } = shell.tableState;
  const { wOf } = shell.cells;
  const { onEditKey } = shell.editKeys;
  const { commitEdit } = shell.draft;
  if (!edit) return null;
  return (
    <input
      ref={cellInput}
      className="ui-asw-sh__input"
      aria-label={`Edit ${cellName(r, c)}`}
      value={edit.text}
      spellCheck={false}
      style={{ minWidth: wOf(c) }}
      size={Math.max(1, edit.text.length + 2)}
      onChange={(e) => setEdit((x) => x && { ...x, text: e.target.value })}
      onKeyDown={onEditKey}
      onBlur={(e) => {
        if (e.relatedTarget === barInput.current) setEdit((x) => x && { ...x, from: "bar" });
        else commitEdit(0, 0, false);
      }}
    />
  );
}

function renderCellContent(shell: SheetState, r: number, c: number, text: string) {
  const { edit } = shell.editState;

  const editing = edit && edit.r === r && edit.c === c;
  if (!editing) return text;
  return edit.from === "cell" ? renderCellEditor(shell, r, c) : edit.text;
}

function cellEvents(shell: SheetState, r: number, c: number) {
  const { pointCell } = shell.points;
  const { within } = shell.context;
  const { setSel } = shell.tableState;
  const { drag, setFill } = shell.pointerState;
  const { extendTo } = shell.movement;
  const { setEdit } = shell.editState;
  const { get } = shell.cells;
  return {
    onPointerDown: (e: ReactPointerEvent) => pointCell(r, c, e),
    onContextMenu: () => !within(r, c) && setSel({ r, c, r2: r, c2: c }),
    onPointerEnter: () => {
      if (drag.current === "cells") extendTo(r, c);
      else if (drag.current === "fill") setFill({ r, c });
    },
    onDoubleClick: () => {
      setSel({ r, c, r2: r, c2: c });
      setEdit({ r, c, text: get(r, c), mode: "edit", from: "cell" });
    },
  };
}

export function renderGridCell(shell: SheetState, r: number, c: number) {
  const { value, get, styleOf, b, cellId, boldOf } = shell.cells;
  const { many } = shell.readout;
  const { sel } = shell.tableState;

  const v = value(r, c);
  const text = shown(get(r, c), v, styleOf(r, c)?.format);
  const inSel = r >= b.r1 && r <= b.r2 && c >= b.c1 && c <= b.c2;
  return (
    <td
      key={c}
      id={cellId(r, c)}
      role="gridcell"
      className="ui-asw-sh__cell"
      aria-selected={inSel}
      aria-label={`${text || "Empty"}, ${cellName(r, c)}`}
      data-num={typeof v === "number" || undefined}
      data-err={isErr(v) || undefined}
      data-bold={boldOf(r, c) || undefined}
      data-sel={(inSel && many && !(r === sel.r && c === sel.c)) || undefined}
      {...cellEvents(shell, r, c)}
    >
      {renderCellContent(shell, r, c, text)}
    </td>
  );
}
