"use client";

import type { sheetCells, useSheetPointer, useTableState } from "./use-grid";
import type { sheetChanges } from "./mutations";
import { number0, type ShellCellStyle } from "../canvas/content";
import { cellName, type SheetModel } from "./model";
import { shiftFormula } from "./changes";
import { setCells } from "./cells";
import type { Clip } from "./measure";

export function copyCells(
  cells: ReturnType<typeof sheetCells>,
  pointerState: ReturnType<typeof useSheetPointer>,
  changes: ReturnType<typeof sheetChanges>,
) {
  const { b, get, styleOf, display } = cells;
  const { clip } = pointerState;
  const { announce } = changes;
  const copyText = (cut: boolean) => {
    const raw: string[][] = [];
    const style: (ShellCellStyle | undefined)[][] = [];
    const rows: string[] = [];
    for (let r = b.r1; r <= b.r2; r++) {
      raw.push([]);
      style.push([]);
      const out: string[] = [];
      for (let c = b.c1; c <= b.c2; c++) {
        raw[raw.length - 1].push(get(r, c));
        style[style.length - 1].push(styleOf(r, c));
        out.push(display(r, c));
      }
      rows.push(out.join("\t"));
    }
    const text = rows.join("\n");
    clip.current = { text, raw, style, r: b.r1, c: b.c1, cut };
    const n = (b.r2 - b.r1 + 1) * (b.c2 - b.c1 + 1);
    announce(
      `${cut ? "Cut" : "Copied"} ${n === 1 ? cellName(b.r1, b.c1) : `${number0.format(n)} cells`}`,
    );
    return text;
  };
  return { copyText };
}

export function pasteCells(
  pointerState: ReturnType<typeof useSheetPointer>,
  tableState: ReturnType<typeof useTableState>,
  cells: ReturnType<typeof sheetCells>,
  changes: ReturnType<typeof sheetChanges>,
) {
  const { clip } = pointerState;
  const { sheet, setSel } = tableState;
  const { b } = cells;
  const { commit } = changes;
  const pasteText = (text: string) => {
    const t = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
    const own = clip.current && clip.current.text === t ? clip.current : null;
    const rows = own ? own.raw : t.split("\n").map((l) => l.split("\t"));
    if (!rows.length || (!t && !own)) return;
    const next = clearCut(sheet, own);
    const cells = [];
    for (let i = 0; i < rows.length; i++)
      for (let j = 0; j < rows[i].length; j++)
        cells.push({
          r: b.r1 + i,
          c: b.c1 + j,
          v: own && !own.cut ? shiftFormula(rows[i][j], b.r1 - own.r, b.c1 - own.c) : rows[i][j],
          ...(own ? { s: own.style[i]?.[j] } : {}),
        });
    const w = Math.max(...rows.map((r) => r.length));
    commit(
      setCells(next, cells),
      `Pasted ${cells.length === 1 ? "1 cell" : `${number0.format(cells.length)} cells`}`,
    );
    setSel({ r: b.r1, c: b.c1, r2: b.r1 + rows.length - 1, c2: b.c1 + w - 1 });
    if (own?.cut) clip.current = null;
  };
  return { pasteText };
}

function clearCut(sheet: SheetModel, own: Clip | null) {
  let next = sheet;
  if (own?.cut) {
    const gone = [];
    for (let i = 0; i < own.raw.length; i++)
      for (let j = 0; j < own.raw[i].length; j++)
        gone.push({
          r: own.r + i,
          c: own.c + j,
          v: "",
          s: undefined as ShellCellStyle | undefined,
        });
    next = setCells(next, gone);
  }
  return next;
}
