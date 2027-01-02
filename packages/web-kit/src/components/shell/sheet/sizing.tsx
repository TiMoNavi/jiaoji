"use client";

import type { sheetCells, useTableState } from "./use-grid";
import type { SheetProps } from "./state";
import { COL_W, colName, type SheetModel } from "./model";
import { makeEval } from "./evaluation";
import { fitWidth } from "./measure";
import { shown } from "./cells";
import { type PointerEvent as ReactPointerEvent, type RefObject, useLayoutEffect } from "react";
import type { sheetChanges } from "./mutations";
import { clamp } from "../layout/limits";

export function useSheetColumns(tableState: ReturnType<typeof useTableState>, options: SheetProps) {
  const { grid, setSheet } = tableState;
  const { meta } = options;
  const font = () =>
    grid.current ? getComputedStyle(grid.current).fontFamily : "Inter, system-ui, sans-serif";
  const fitCol = (s: SheetModel, c: number, min = 40) => {
    const ev = makeEval((r, j) => s.data[r]?.[j] ?? "");
    return fitWidth(
      s.data.map((row, r) => ({
        text: shown(row[c] ?? "", ev(r, c), s.style[r]?.[c]?.format),
        bold: s.style[r]?.[c]?.bold ?? r === 0,
      })),
      font(),
      min,
    );
  };

  // A sheet without widths of its own opens with each column fitted to what's in it
  useLayoutEffect(() => {
    if (meta?.widths?.length) return;
    setSheet((s) => ({
      ...s,
      widths: (s.data[0] ?? []).map((_, c) => Math.max(COL_W, fitCol(s, c))),
    }));
  }, []);
  return { fitCol };
}

export function recordWidths(
  tableState: ReturnType<typeof useTableState>,
  changes: ReturnType<typeof sheetChanges>,
) {
  const { hist, setSheet } = tableState;
  const { emit, announce } = changes;
  const recordColumnResize = (c: number, next: SheetModel, start: SheetModel) => {
    hist.current.past.push(start);
    hist.current.future = [];
    setSheet(next);
    emit(next);
    announce(`Column ${colName(c)} ${next.widths[c]} pixels wide`);
  };
  return { recordColumnResize };
}

export function dragColumn(
  tableState: ReturnType<typeof useTableState>,
  cells: ReturnType<typeof sheetCells>,
  saveWidths: ReturnType<typeof recordWidths>,
) {
  const { sheet, wrap, setSheet } = tableState;
  const { wOf } = cells;
  const { recordColumnResize } = saveWidths;
  /* Column edges: drag to resize, double-click to fit */
  const resize = (c: number) => (e: ReactPointerEvent<HTMLSpanElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const start = sheet;
    const x0 = e.clientX;
    const w0 = wOf(c);
    const el = e.currentTarget;
    const k = sheetScale(wrap);
    el.setPointerCapture(e.pointerId);
    const widthsAt = (w: number) => resizedWidths(start, c, w);
    const move = (ev: PointerEvent) =>
      setSheet((s) => ({ ...s, widths: widthsAt(w0 + (ev.clientX - x0) / k) }));
    const end = (ev: PointerEvent) => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", end);
      if (ev.clientX === x0) return setSheet(start);
      const next = { ...start, widths: widthsAt(w0 + (ev.clientX - x0) / k) };
      recordColumnResize(c, next, start);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", end);
  };
  return { resize };
}

export function fitColumn(
  tableState: ReturnType<typeof useTableState>,
  columns: ReturnType<typeof useSheetColumns>,
  changes: ReturnType<typeof sheetChanges>,
) {
  const { sheet } = tableState;
  const { fitCol } = columns;
  const { commit } = changes;
  const autofit = (c: number) => {
    const widths = [...sheet.widths];
    while (widths.length <= c) widths.push(COL_W);
    widths[c] = fitCol(sheet, c);
    commit({ ...sheet, widths }, `Column ${colName(c)} fitted`);
  };
  return { autofit };
}

function sheetScale(wrap: RefObject<HTMLDivElement | null>) {
  // The pointer moves in screen pixels – in a scaled preview those are smaller or larger than the sheet's own
  const k =
    wrap.current && wrap.current.offsetWidth
      ? wrap.current.getBoundingClientRect().width / wrap.current.offsetWidth || 1
      : 1;
  return k;
}

function resizedWidths(start: SheetModel, c: number, w: number) {
  const widths = [...start.widths];
  while (widths.length <= c) widths.push(COL_W);
  widths[c] = Math.round(clamp(w, 32, 480));
  return widths;
}
