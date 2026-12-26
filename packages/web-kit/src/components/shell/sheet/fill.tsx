"use client";

import type { sheetCells, useSheetPointer, useTableState } from "./use-grid";
import type { sheetChanges } from "./mutations";
import { setCells } from "./cells";
import { number0 } from "../canvas/content";
import { useEffect } from "react";
import type { box } from "./model";
import { shiftFormula } from "./changes";

export function fillCells(
  pointerState: ReturnType<typeof useSheetPointer>,
  cells: ReturnType<typeof sheetCells>,
  changes: ReturnType<typeof sheetChanges>,
  tableState: ReturnType<typeof useTableState>,
) {
  const { fillRef, setFill } = pointerState;
  const { b, get, styleOf } = cells;
  const { commit } = changes;
  const { sheet, setSel } = tableState;
  const doFill = () => {
    const t = fillRef.current;
    setFill(null);
    if (!t) return;
    const down = Math.max(t.r - b.r2, b.r1 - t.r, 0);
    const across = Math.max(t.c - b.c2, b.c1 - t.c, 0);
    if (!down && !across) return;
    const h = b.r2 - b.r1 + 1;
    const w = b.c2 - b.c1 + 1;
    const to =
      down >= across
        ? { r1: Math.min(b.r1, t.r), r2: Math.max(b.r2, t.r), c1: b.c1, c2: b.c2 }
        : { r1: b.r1, r2: b.r2, c1: Math.min(b.c1, t.c), c2: Math.max(b.c2, t.c) };
    const cells = expandFill(to, b, h, w, get, styleOf);
    commit(setCells(sheet, cells), `Filled ${number0.format(cells.length)} cells`);
    setSel({
      r: b.r1,
      c: b.c1,
      r2: to.r1 < b.r1 ? to.r1 : to.r2,
      c2: to.c1 < b.c1 ? to.c1 : to.c2,
    });
  };
  return { doFill };
}

export function useReleasePointer(
  pointerState: ReturnType<typeof useSheetPointer>,
  fillAction: ReturnType<typeof fillCells>,
) {
  const { drag } = pointerState;
  const { doFill } = fillAction;
  useEffect(() => {
    const up = () => {
      if (drag.current === "fill") doFill();
      drag.current = null;
    };
    window.addEventListener("pointerup", up);
    return () => window.removeEventListener("pointerup", up);
  });
}

function expandFill(
  to: ReturnType<typeof box>,
  b: ReturnType<typeof box>,
  h: number,
  w: number,
  get: ReturnType<typeof sheetCells>["get"],
  styleOf: ReturnType<typeof sheetCells>["styleOf"],
) {
  const cells = [];
  for (let r = to.r1; r <= to.r2; r++)
    for (let c = to.c1; c <= to.c2; c++) {
      if (r >= b.r1 && r <= b.r2 && c >= b.c1 && c <= b.c2) continue;
      const sr = b.r1 + ((((r - b.r1) % h) + h) % h);
      const sc = b.c1 + ((((c - b.c1) % w) + w) % w);
      cells.push({ r, c, v: shiftFormula(get(sr, sc), r - sr, c - sc), s: styleOf(sr, sc) });
    }
  return cells;
}
