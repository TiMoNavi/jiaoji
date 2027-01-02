"use client";

import type { ShellCellStyle } from "../canvas/content";

/* ---------- Sheet: a small Excel ---------- */
export type SheetModel = {
  data: string[][];
  style: (ShellCellStyle | undefined)[][];
  widths: number[];
};

/** The active cell (r, c) and the other corner of the selection (r2, c2) */
export type Sel = { r: number; c: number; r2: number; c2: number };

export type SheetMemo = { sel: Sel };

export type Val = number | string | boolean | null | { err: string };

export type FNode =
  | { k: "lit"; v: Val }
  | { k: "ref"; r: number; c: number }
  | { k: "range"; r1: number; c1: number; r2: number; c2: number }
  | { k: "fn"; name: string; args: FNode[] }
  | { k: "un"; op: string; a: FNode }
  | { k: "bin"; op: string; a: FNode; b: FNode };

export type Tok = { t: string; v?: string | number; r?: number; c?: number };

export const ROW_H = 26;

export const HEAD_H = 22;

export const NUM_W = 30;

export const COL_W = 76;

export const colName = (c: number) => {
  let s = "";
  for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26))
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

export const colIndex = (s: string) =>
  [...s.toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

export const cellName = (r: number, c: number) => `${colName(c)}${r + 1}`;

export const box = (s: Sel) => ({
  r1: Math.min(s.r, s.r2),
  r2: Math.max(s.r, s.r2),
  c1: Math.min(s.c, s.c2),
  c2: Math.max(s.c, s.c2),
});

export const isErr = (v: unknown): v is { err: string } =>
  typeof v === "object" && v !== null && "err" in v;

export const hasStyle = (s?: ShellCellStyle) =>
  !!s && (s.bold !== undefined || (!!s.format && s.format !== "general"));

/**
 * A number as it's typed: "5,000", "1.8%" (0.018, like Excel) – and a number with a short unit after it, "38 ms",
 * "1.1 GB", counts as that number, so SUM over a column of timings works. "20k a minute" is text
 */
const LEAD =
  /^\s*([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|[+-]?\.\d+)\s*(%?)\s*([A-Za-zµ/]{0,4})\s*$/;

export const leadNum = (s: string) => {
  const m = LEAD.exec(s);
  if (!m) return null;
  const n = parseFloat(m[1].replace(/,/g, ""));
  return m[2] ? n / 100 : n;
};

/** A number without a unit – only those take a number format */
export const plainNum = (s: string) => {
  const m = LEAD.exec(s);
  return !!m && !m[3];
};
