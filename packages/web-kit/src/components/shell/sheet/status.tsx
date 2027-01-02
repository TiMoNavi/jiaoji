"use client";

import type { sheetCells, useSheetPointer, useTableState } from "./use-grid";
import { type CSSProperties, useLayoutEffect, useMemo, useState } from "react";
import { HEAD_H, ROW_H, cellName } from "./model";

export function useSheetStatistics(
  cells: ReturnType<typeof sheetCells>,
  tableState: ReturnType<typeof useTableState>,
) {
  const { b, value } = cells;
  const { sheet } = tableState;
  // What the status bar says: only once more than one cell is selected
  const many = b.r1 !== b.r2 || b.c1 !== b.c2;
  const stats = useMemo(() => {
    if (!many) return null;
    const l: number[] = [];
    for (let r = b.r1; r <= Math.min(b.r2, sheet.data.length - 1); r++)
      for (let c = b.c1; c <= b.c2; c++) {
        const v = value(r, c);
        if (typeof v === "number") l.push(v);
      }
    if (!l.length) return null;
    const sum = l.reduce((s, x) => s + x, 0);
    return { sum, avg: sum / l.length, n: l.length };
  }, [many, b.r1, b.r2, b.c1, b.c2, value, sheet.data.length]);
  return { many, stats };
}

export function sheetSummary(
  readout: ReturnType<typeof useSheetStatistics>,
  cells: ReturnType<typeof sheetCells>,
  tableState: ReturnType<typeof useTableState>,
) {
  const { many } = readout;
  const { b, styleOf, xOf, C } = cells;
  const { sel } = tableState;
  const refText = many ? `${cellName(b.r1, b.c1)}:${cellName(b.r2, b.c2)}` : cellName(sel.r, sel.c);
  const active = styleOf(sel.r, sel.c);
  const fmt = active?.format ?? "general";
  const total = xOf(C);
  const ring0 = {
    left: xOf(b.c1),
    top: HEAD_H + b.r1 * ROW_H,
    width: xOf(b.c2 + 1) - xOf(b.c1),
    height: (b.r2 - b.r1 + 1) * ROW_H,
  };
  return { refText, fmt, total, ring0 };
}

export function useCellPositions(
  tableState: ReturnType<typeof useTableState>,
  cells: ReturnType<typeof sheetCells>,
) {
  const { wrap, sel } = tableState;
  const { cellId, b } = cells;
  // The rings sit exactly on the cells' edges: measured from the cells themselves once they're laid out, so rounding,
  // the half-pixel gridlines or a taller row can never shift them
  const [boxes, setBoxes] = useState<{ range: CSSProperties; cell: CSSProperties } | null>(null);
  useLayoutEffect(() => {
    const box = wrap.current;
    if (!box) return;
    const at = (r: number, c: number) =>
      document.getElementById(cellId(r, c))?.getBoundingClientRect();
    const a = at(b.r1, b.c1);
    const z = at(b.r2, b.c2);
    const one = at(sel.r, sel.c);
    if (!a || !z || !one) return setBoxes((was) => (was === null ? was : null));
    const o = box.getBoundingClientRect();
    // Measured on screen, drawn in the sheet's own pixels – in a scaled preview (zoom or transform) they differ by this
    const k = box.offsetWidth ? o.width / box.offsetWidth || 1 : 1;
    const x = (v: number) => (v - o.left) / k + box.scrollLeft;
    const y = (v: number) => (v - o.top) / k + box.scrollTop;
    const next = {
      range: {
        left: x(a.left),
        top: y(a.top),
        width: (z.right - a.left) / k,
        height: (z.bottom - a.top) / k,
      },
      cell: { left: x(one.left), top: y(one.top), width: one.width / k, height: one.height / k },
    };
    // Only when something moved – this runs after every render (column widths, edits and rows all shift cells)
    setBoxes((was) => (was && JSON.stringify(was) === JSON.stringify(next) ? was : next));
  });
  return { boxes };
}

export function selectionOutlines(
  position: ReturnType<typeof useCellPositions>,
  summary: ReturnType<typeof sheetSummary>,
  pointerState: ReturnType<typeof useSheetPointer>,
  cells: ReturnType<typeof sheetCells>,
) {
  const { boxes } = position;
  const { ring0 } = summary;
  const { fill } = pointerState;
  const { b, xOf } = cells;
  const ring = boxes?.range ?? ring0;
  const fillBox = fill
    ? (() => {
        const down =
          Math.max(fill.r - b.r2, b.r1 - fill.r, 0) >= Math.max(fill.c - b.c2, b.c1 - fill.c, 0);
        const r1 = down ? Math.min(b.r1, fill.r) : b.r1;
        const r2 = down ? Math.max(b.r2, fill.r) : b.r2;
        const c1 = down ? b.c1 : Math.min(b.c1, fill.c);
        const c2 = down ? b.c2 : Math.max(b.c2, fill.c);
        return {
          left: xOf(c1),
          top: HEAD_H + r1 * ROW_H,
          width: xOf(c2 + 1) - xOf(c1),
          height: (r2 - r1 + 1) * ROW_H,
        };
      })()
    : null;
  return { ring, fillBox };
}
