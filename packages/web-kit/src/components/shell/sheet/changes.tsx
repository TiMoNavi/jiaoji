"use client";

import { COL_W, colIndex, colName, isErr, type SheetModel, type Val } from "./model";
import { blankRow } from "./cells";

type RefMap = (
  r: number,
  c: number,
  part: "one" | "start" | "end",
  fixedR: boolean,
  fixedC: boolean,
) => [number, number] | null;

const REFS =
  /(?<![A-Za-z0-9_$.])(\$?)([A-Za-z]{1,3})(\$?)(\d+)(?::(\$?)([A-Za-z]{1,3})(\$?)(\d+))?(?![A-Za-z0-9_(])/g;

/** Rewrites the refs of a formula – after rows or columns moved, or when it's copied elsewhere. A ref that's gone is #REF! */
const rewrite = (f: string, map: RefMap) =>
  f
    .split(/("(?:[^"]|"")*")/)
    .map((part, i) =>
      i % 2
        ? part
        : part.replace(
            REFS,
            (
              _m,
              d1: string,
              c1: string,
              d2: string,
              r1: string,
              d3?: string,
              c2?: string,
              d4?: string,
              r2?: string,
            ) => {
              const a = map(+r1 - 1, colIndex(c1), c2 === undefined ? "one" : "start", !!d2, !!d1);
              if (c2 === undefined) return a ? `${d1}${colName(a[1])}${d2}${a[0] + 1}` : "#REF!";
              const b = map(+r2! - 1, colIndex(c2), "end", !!d4, !!d3);
              if (!a || !b || a[0] > b[0] || a[1] > b[1]) return "#REF!";
              return `${d1}${colName(a[1])}${d2}${a[0] + 1}:${d3}${colName(b[1])}${d4}${b[0] + 1}`;
            },
          ),
    )
    .join("");

const rewriteAll = (data: string[][], map: RefMap) =>
  data.map((row) =>
    row.some((v) => v.startsWith("="))
      ? row.map((v) => (v.startsWith("=") ? rewrite(v, map) : v))
      : row,
  );

/** Relative refs move with a copied formula, $-fixed ones stay */
export const shiftFormula = (v: string, dr: number, dc: number) =>
  v.startsWith("=")
    ? rewrite(v, (r, c, _p, fr, fc) =>
        (fr ? r : r + dr) < 0 || (fc ? c : c + dc) < 0 ? null : [fr ? r : r + dr, fc ? c : c + dc],
      )
    : v;

export const insertAt = (s: SheetModel, axis: "row" | "col", at: number): SheetModel => {
  const cols = s.data[0]?.length ?? 1;
  const style = Array.from({ length: s.data.length }, (_, i) => [...(s.style[i] ?? [])]);
  if (axis === "row") {
    const data = [...s.data];
    while (data.length < at) {
      data.push(blankRow(cols));
      style.push([]);
    }
    data.splice(at, 0, blankRow(cols));
    style.splice(at, 0, []);
    return { ...s, data: rewriteAll(data, (r, c) => [r >= at ? r + 1 : r, c]), style };
  }
  const data = s.data.map((row) => {
    const next = row.length < at ? [...row, ...blankRow(at - row.length)] : [...row];
    next.splice(at, 0, "");
    return next;
  });
  style.forEach((row) => row.length >= at && row.splice(at, 0, undefined));
  const widths = [...s.widths];
  if (widths.length >= at) widths.splice(at, 0, COL_W);
  return { data: rewriteAll(data, (r, c) => [r, c >= at ? c + 1 : c]), style, widths };
};

export const removeAt = (s: SheetModel, axis: "row" | "col", a: number, b: number): SheetModel => {
  const n = b - a + 1;
  const gone = (v: number, part: "one" | "start" | "end") =>
    v < a ? v : v > b ? v - n : part === "start" ? a : part === "end" ? a - 1 : null;
  if (axis === "row") {
    const keep = (_: unknown, i: number) => i < a || i > b;
    const map: RefMap = (r, c, p) => {
      const v = gone(r, p);
      return v === null || v < 0 ? null : [v, c];
    };
    return {
      ...s,
      data: rewriteAll(s.data.filter(keep), map),
      style: Array.from({ length: s.data.length }, (_, i) => s.style[i] ?? []).filter(keep),
    };
  }
  const keep = (_: unknown, j: number) => j < a || j > b;
  const map: RefMap = (r, c, p) => {
    const v = gone(c, p);
    return v === null || v < 0 ? null : [r, v];
  };
  const data = s.data.map((row) => row.filter(keep));
  return {
    data: rewriteAll(data[0]?.length ? data : data.map(() => [""]), map),
    style: s.style.map((row) => (row ?? []).filter(keep)),
    widths: s.widths.filter(keep),
  };
};

/**
 * Sorts the rows under the header by one column – numbers before text, empty cells last – rows keep their styles.
 * Like Excel, only the block of data around the header: it ends at the first empty row, so totals below a gap stay put
 */
export const sortModel = (
  s: SheetModel,
  col: number,
  dir: 1 | -1,
  val: (r: number, c: number) => Val,
): SheetModel => {
  const gap = s.data.findIndex((row, i) => i > 0 && row.every((v) => v === ""));
  const n = gap < 0 ? s.data.length : gap;
  if (n < 3) return s;
  const style = Array.from({ length: s.data.length }, (_, i) => s.style[i] ?? []);
  const key = (r: number) => {
    const v = val(r, col);
    return v === null || v === "" ? null : v;
  };
  const rows = Array.from({ length: n - 1 }, (_, i) => i + 1).sort((a, b) => {
    const x = key(a);
    const y = key(b);
    if (x === null || y === null) return x === y ? a - b : x === null ? 1 : -1;
    if (typeof x === "number" && typeof y === "number") return (x - y) * dir || a - b;
    if ((typeof x === "number") !== (typeof y === "number"))
      return (typeof x === "number" ? -1 : 1) * dir;
    const tx = isErr(x) ? x.err : String(x);
    const ty = isErr(y) ? y.err : String(y);
    return tx.localeCompare(ty, "en", { numeric: true, sensitivity: "base" }) * dir || a - b;
  });
  return {
    ...s,
    data: [s.data[0], ...rows.map((i) => s.data[i]), ...s.data.slice(n)],
    style: [style[0], ...rows.map((i) => style[i]), ...style.slice(n)],
  };
};
