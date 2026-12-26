"use client";

import type { sheetCells, useSheetEditor, useSheetPointer, useTableState } from "./use-grid";
import { clamp } from "../layout/limits";
import { type PointerEvent as ReactPointerEvent, useEffect } from "react";
import { NUM_W, cellName } from "./model";
import { revealY } from "../editing/view";
import type { editActions } from "./edit";

export function moveCell(
  cells: ReturnType<typeof sheetCells>,
  tableState: ReturnType<typeof useTableState>,
) {
  const { R, C } = cells;
  const { setSel } = tableState;
  /* Selection */
  const moveTo = (r: number, c: number) => {
    const nr = clamp(r, 0, R - 1);
    const nc = clamp(c, 0, C - 1);
    setSel({ r: nr, c: nc, r2: nr, c2: nc });
  };
  const extendTo = (r: number, c: number) =>
    setSel((s) => ({ ...s, r2: clamp(r, 0, R - 1), c2: clamp(c, 0, C - 1) }));
  return { moveTo, extendTo };
}

export function jumpCell(cells: ReturnType<typeof sheetCells>) {
  const { R, C, get } = cells;
  /** ⌘ + an arrow: to the edge of the data, like Excel – the end of this block, or the start of the next one */
  const jump = (r: number, c: number, dr: number, dc: number): [number, number] => {
    const inside = (y: number, x: number) => y >= 0 && y < R && x >= 0 && x < C;
    const full = (y: number, x: number) => get(y, x) !== "";
    let y = r + dr;
    let x = c + dc;
    if (!inside(y, x)) return [r, c];
    if (full(r, c) && full(y, x)) {
      while (inside(y + dr, x + dc) && full(y + dr, x + dc)) {
        y += dr;
        x += dc;
      }
      return [y, x];
    }
    while (inside(y, x) && !full(y, x)) {
      y += dr;
      x += dc;
    }
    return inside(y, x) ? [y, x] : [clamp(y, 0, R - 1), clamp(x, 0, C - 1)];
  };
  return { jump };
}

export function useSelectionScroll(
  tableState: ReturnType<typeof useTableState>,
  cells: ReturnType<typeof sheetCells>,
) {
  const { wrap, sel, grid } = tableState;
  const { xOf, wOf, cellId } = cells;
  // The moving corner stays in sight – the sheet scrolls sideways inside itself, the panel up and down
  useEffect(() => {
    const w = wrap.current;
    if (!w) return;
    const left = xOf(sel.c2) - NUM_W;
    const right = xOf(sel.c2) + wOf(sel.c2);
    if (left < w.scrollLeft) w.scrollLeft = left;
    else if (right > w.scrollLeft + w.clientWidth) w.scrollLeft = right - w.clientWidth;
    if (grid.current?.contains(document.activeElement))
      revealY(document.getElementById(cellId(sel.r2, sel.c2)));
  }, [sel]);
}

export function selectCell(
  editState: ReturnType<typeof useSheetEditor>,
  tableState: ReturnType<typeof useTableState>,
  draft: ReturnType<typeof editActions>,
  movement: ReturnType<typeof moveCell>,
  pointerState: ReturnType<typeof useSheetPointer>,
) {
  const { editRef, setEdit } = editState;
  const { barInput, cellInput, setSel } = tableState;
  const { commitEdit } = draft;
  const { extendTo } = movement;
  const { drag } = pointerState;
  /* Pointer: cells, letters, numbers */
  const pointCell = (r: number, c: number, e: ReactPointerEvent) => {
    const ed = editRef.current;
    // Writing a formula: a click puts that cell's name into it
    if (
      ed &&
      ed.text.startsWith("=") &&
      /[=(+\-*/,:<>&^]$/.test(ed.text) &&
      !(ed.r === r && ed.c === c)
    ) {
      e.preventDefault();
      setEdit({ ...ed, text: ed.text + cellName(r, c) });
      (ed.from === "bar" ? barInput : cellInput).current?.focus();
      return;
    }
    if (e.button !== 0) return;
    if (ed && (ed.r !== r || ed.c !== c)) commitEdit(0, 0, false);
    if (ed && ed.r === r && ed.c === c) return;
    if (e.shiftKey) extendTo(r, c);
    else {
      setSel({ r, c, r2: r, c2: c });
      drag.current = "cells";
    }
  };
  return { pointCell };
}

export function selectRange(
  draft: ReturnType<typeof editActions>,
  tableState: ReturnType<typeof useTableState>,
  cells: ReturnType<typeof sheetCells>,
  pointerState: ReturnType<typeof useSheetPointer>,
) {
  const { commitEdit } = draft;
  const { setSel } = tableState;
  const { R, C } = cells;
  const { drag } = pointerState;
  const pointCol = (c: number, e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    commitEdit(0, 0, false);
    if (e.shiftKey) setSel((s) => ({ ...s, r: 0, r2: R - 1, c2: c }));
    else setSel({ r: 0, c, r2: R - 1, c2: c });
    drag.current = "cols";
  };
  const pointRow = (r: number, e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    commitEdit(0, 0, false);
    if (e.shiftKey) setSel((s) => ({ ...s, c: 0, c2: C - 1, r2: r }));
    else setSel({ r, c: 0, r2: r, c2: C - 1 });
    drag.current = "rows";
  };
  return { pointCol, pointRow };
}
