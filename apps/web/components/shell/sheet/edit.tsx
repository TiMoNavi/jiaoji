"use client";

import type { sheetCells, useSheetEditor, useTableState } from "./use-grid";
import { type KeyboardEvent as ReactKeyboardEvent, useLayoutEffect } from "react";
import type { sheetChanges } from "./mutations";
import type { moveCell } from "./selection";
import { setCells, shown } from "./cells";
import { cellName } from "./model";
import { makeEval } from "./evaluation";

export function useStartEdit(
  editState: ReturnType<typeof useSheetEditor>,
  tableState: ReturnType<typeof useTableState>,
  cells: ReturnType<typeof sheetCells>,
) {
  const { setEdit, edit } = editState;
  const { sel, cellInput } = tableState;
  const { get } = cells;
  /* Editing */
  const startEdit = (mode: "enter" | "edit", text?: string) =>
    setEdit({ r: sel.r, c: sel.c, text: text ?? get(sel.r, sel.c), mode, from: "cell" });
  useLayoutEffect(() => {
    if (edit?.from !== "cell") return;
    const el = cellInput.current;
    if (!el || document.activeElement === el) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, [edit?.from, edit?.r, edit?.c]);
  return { startEdit };
}

export function editActions(
  editState: ReturnType<typeof useSheetEditor>,
  cells: ReturnType<typeof sheetCells>,
  changes: ReturnType<typeof sheetChanges>,
  tableState: ReturnType<typeof useTableState>,
  movement: ReturnType<typeof moveCell>,
) {
  const { editRef, setEdit } = editState;
  const { get } = cells;
  const { commit } = changes;
  const { sheet, grid } = tableState;
  const { moveTo } = movement;
  const commitEdit = (dr = 0, dc = 0, refocus = true) => {
    const e = editRef.current;
    if (!e) return;
    editRef.current = null;
    setEdit(null);
    if (e.text !== get(e.r, e.c))
      commit(
        setCells(sheet, [{ r: e.r, c: e.c, v: e.text }]),
        e.text.startsWith("=")
          ? `${cellName(e.r, e.c)}: ${shown(e.text, makeEval((r, c) => (r === e.r && c === e.c ? e.text : get(r, c)))(e.r, e.c))}`
          : undefined,
      );
    if (dr || dc) moveTo(e.r + dr, e.c + dc);
    if (refocus) grid.current?.focus({ preventScroll: true });
  };
  const cancelEdit = () => {
    editRef.current = null;
    setEdit(null);
    grid.current?.focus({ preventScroll: true });
  };
  return { commitEdit, cancelEdit };
}

export function editKeyboard(
  draft: ReturnType<typeof editActions>,
  editState: ReturnType<typeof useSheetEditor>,
) {
  const { commitEdit, cancelEdit } = draft;
  const { editRef } = editState;
  const onEditKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation();
    const k = e.key;
    if (k === "Enter") {
      e.preventDefault();
      commitEdit(e.shiftKey ? -1 : 1, 0);
    } else if (k === "Tab") {
      e.preventDefault();
      commitEdit(0, e.shiftKey ? -1 : 1);
    } else if (k === "Escape") {
      e.preventDefault();
      cancelEdit();
    } else if (
      editRef.current?.mode === "enter" &&
      editRef.current.from === "cell" &&
      k.startsWith("Arrow")
    ) {
      // Typed into the cell: an arrow writes it and moves on, like Excel – after F2 it moves the caret
      e.preventDefault();
      commitEdit(
        k === "ArrowDown" ? 1 : k === "ArrowUp" ? -1 : 0,
        k === "ArrowRight" ? 1 : k === "ArrowLeft" ? -1 : 0,
      );
    }
  };
  return { onEditKey };
}
