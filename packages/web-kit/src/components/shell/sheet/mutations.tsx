"use client";

import type { sheetCells, useSheetPointer, useTableState } from "./use-grid";
import type { SheetProps } from "./state";
import { colName, type SheetModel } from "./model";
import { NUM_FMT, fromModel, setCells } from "./cells";
import type { ShellCellStyle, ShellNumberFormat } from "../canvas/content";
import { insertAt, removeAt, sortModel } from "./changes";
import type { moveCell } from "./selection";

export function sheetChanges(
  pointerState: ReturnType<typeof useSheetPointer>,
  options: SheetProps,
  tableState: ReturnType<typeof useTableState>,
) {
  const { setSaid } = pointerState;
  const { onChange } = options;
  const { hist, sheet, setSheet } = tableState;
  const announce = (text: string) => {
    setSaid("");
    window.setTimeout(() => setSaid(text), 30);
  };
  const emit = (s: SheetModel) => {
    const out = fromModel(s);
    onChange(out.table, out.sheet);
  };
  const commit = (next: SheetModel, say?: string) => {
    hist.current.past.push(sheet);
    if (hist.current.past.length > 100) hist.current.past.shift();
    hist.current.future = [];
    setSheet(next);
    emit(next);
    if (say) announce(say);
  };
  return { announce, emit, commit };
}

export function sheetHistory(
  tableState: ReturnType<typeof useTableState>,
  changes: ReturnType<typeof sheetChanges>,
) {
  const { hist, sheet, setSheet } = tableState;
  const { announce, emit } = changes;
  const undo = () => {
    const prev = hist.current.past.pop();
    if (!prev) return announce("Nothing to undo");
    hist.current.future.push(sheet);
    setSheet(prev);
    emit(prev);
    announce("Undone");
  };
  const redo = () => {
    const next = hist.current.future.pop();
    if (!next) return announce("Nothing to redo");
    hist.current.past.push(sheet);
    setSheet(next);
    emit(next);
    announce("Redone");
  };
  return { undo, redo };
}

export function formatSelection(
  cells: ReturnType<typeof sheetCells>,
  tableState: ReturnType<typeof useTableState>,
  changes: ReturnType<typeof sheetChanges>,
) {
  const { b, get, R, C, styleOf, boldOf } = cells;
  const { sheet, sel } = tableState;
  const { commit } = changes;
  /* Changes */
  const clearSel = () => {
    const cells = [];
    for (let r = b.r1; r <= Math.min(b.r2, sheet.data.length - 1); r++)
      for (let c = b.c1; c <= b.c2; c++) if (get(r, c) !== "") cells.push({ r, c, v: "" });
    if (cells.length) commit(setCells(sheet, cells), "Cleared");
  };
  const styleSel = (
    patch: (s: ShellCellStyle | undefined, r: number, c: number) => ShellCellStyle,
    say: string,
  ) => {
    const cells = [];
    for (let r = b.r1; r <= Math.min(b.r2, R - 5); r++)
      for (let c = b.c1; c <= Math.min(b.c2, C - 3); c++)
        cells.push({ r, c, s: patch(styleOf(r, c), r, c) });
    if (cells.length) commit(setCells(sheet, cells), say);
  };
  const toggleBold = () => {
    const on = !boldOf(sel.r, sel.c);
    styleSel((s) => ({ ...s, bold: on }), on ? "Bold" : "Not bold");
  };
  const setFormat = (f: ShellNumberFormat) =>
    styleSel((s) => ({ ...s, format: f }), `${NUM_FMT[f].label} format`);
  return { clearSel, toggleBold, setFormat };
}

export function sortAndInsert(
  changes: ReturnType<typeof sheetChanges>,
  tableState: ReturnType<typeof useTableState>,
  cells: ReturnType<typeof sheetCells>,
) {
  const { commit } = changes;
  const { sheet, sel, setSel } = tableState;
  const { value, b } = cells;
  const sort = (dir: 1 | -1) => {
    commit(
      sortModel(sheet, sel.c, dir, value),
      `Sorted by column ${colName(sel.c)}, ${dir === 1 ? "A to Z" : "Z to A"}`,
    );
  };
  const insert = (axis: "row" | "col", after = false) => {
    const at = axis === "row" ? (after ? b.r2 + 1 : b.r1) : after ? b.c2 + 1 : b.c1;
    commit(
      insertAt(sheet, axis, at),
      axis === "row"
        ? `Row inserted ${after ? "below" : "above"} ${(after ? b.r2 : b.r1) + 1}`
        : `Column inserted ${after ? "right" : "left"} of ${colName(after ? b.c2 : b.c1)}`,
    );
    if (!after)
      setSel((x) =>
        axis === "row" ? { ...x, r: x.r + 1, r2: x.r2 + 1 } : { ...x, c: x.c + 1, c2: x.c2 + 1 },
      );
  };
  return { sort, insert };
}

export function removeRowsOrColumns(
  cells: ReturnType<typeof sheetCells>,
  tableState: ReturnType<typeof useTableState>,
  changes: ReturnType<typeof sheetChanges>,
  movement: ReturnType<typeof moveCell>,
) {
  const { b } = cells;
  const { sheet, sel } = tableState;
  const { announce, commit } = changes;
  const { moveTo } = movement;
  const remove = (axis: "row" | "col") => {
    const [a, z] = axis === "row" ? [b.r1, b.r2] : [b.c1, b.c2];
    const has = axis === "row" ? a < sheet.data.length : a < (sheet.data[0]?.length ?? 0);
    if (!has) return announce("Nothing to delete there");
    const next = removeAt(sheet, axis, a, z);
    commit(
      next,
      axis === "row"
        ? a === z
          ? `Row ${a + 1} deleted`
          : `Rows ${a + 1} to ${z + 1} deleted`
        : a === z
          ? `Column ${colName(a)} deleted`
          : `Columns ${colName(a)} to ${colName(z)} deleted`,
    );
    moveTo(axis === "row" ? a : sel.r, axis === "row" ? sel.c : a);
  };
  return { remove };
}
