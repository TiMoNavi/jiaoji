"use client";

import type { ShellArtifact, ShellCellStyle, ShellNumberFormat } from "../canvas/content";
import type { IconSvgElement } from "@hugeicons/react";
import {
  Dollar01Icon,
  PercentIcon,
  TextFontIcon,
  TextNumberSignIcon,
} from "@hugeicons/core-free-icons";
import { hasStyle, isErr, plainNum, type SheetModel, type Val } from "./model";

export const NUM_FMT: Record<
  ShellNumberFormat,
  { label: string; icon: IconSvgElement; f: Intl.NumberFormat }
> = {
  general: {
    label: "General",
    icon: TextFontIcon,
    f: new Intl.NumberFormat("en", { maximumFractionDigits: 10 }),
  },
  number: {
    label: "Number",
    icon: TextNumberSignIcon,
    f: new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  },
  percent: {
    label: "Percent",
    icon: PercentIcon,
    f: new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 2 }),
  },
  currency: {
    label: "Currency",
    icon: Dollar01Icon,
    f: new Intl.NumberFormat("en", { style: "currency", currency: "USD" }),
  },
};

export const statFmt = new Intl.NumberFormat("en", { maximumFractionDigits: 4 });

/** What a cell shows: a formula's result in the cell's number format; a typed value as typed, unless it's a plain number with a format */
export const shown = (raw: string, v: Val, f: ShellNumberFormat = "general") => {
  if (isErr(v)) return v.err;
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (v === null) return "";
  if (typeof v === "number")
    return !raw.startsWith("=") && (f === "general" || !plainNum(raw))
      ? raw
      : NUM_FMT[f].f.format(v);
  return v;
};

export const blankRow = (n: number) => Array.from({ length: n }, () => "");

/** The sheet a table opens as – rows as long as the longest one, the styles laid out by cell */
export const toModel = (table: string[][], meta?: ShellArtifact["sheet"]): SheetModel => {
  const cols = Math.max(1, ...table.map((r) => r.length));
  const data = table.map((r) => Array.from({ length: cols }, (_, j) => r[j] ?? ""));
  return {
    data,
    style: data.map((r, i) => r.map((_, j) => meta?.styles?.[`${i}:${j}`])),
    widths: meta?.widths ?? [],
  };
};

/** Back to a table – trailing empty rows and columns trimmed – and the widths and styles beside it */
export const fromModel = (s: SheetModel) => {
  let R = 0;
  let C = 0;
  s.data.forEach((row, i) =>
    row.forEach((v, j) => {
      if (v !== "" || hasStyle(s.style[i]?.[j])) {
        R = Math.max(R, i + 1);
        C = Math.max(C, j + 1);
      }
    }),
  );
  const styles: Record<string, ShellCellStyle> = {};
  s.style.forEach((row, i) => row?.forEach((st, j) => hasStyle(st) && (styles[`${i}:${j}`] = st!)));
  return {
    table: R ? s.data.slice(0, R).map((row) => row.slice(0, C)) : [[""]],
    sheet: { widths: s.widths, styles },
  };
};

/** Writes values and / or styles; the sheet grows to take them */
export const setCells = (
  s: SheetModel,
  cells: { r: number; c: number; v?: string; s?: ShellCellStyle }[],
): SheetModel => {
  const cols = Math.max(s.data[0]?.length ?? 0, ...cells.map((x) => x.c + 1));
  const rows = Math.max(s.data.length, ...cells.map((x) => x.r + 1));
  const data = Array.from({ length: rows }, (_, i) => {
    const row = s.data[i] ?? [];
    return row.length < cols ? [...row, ...blankRow(cols - row.length)] : row;
  });
  const style = Array.from({ length: rows }, (_, i) => s.style[i] ?? []);
  const fresh = new Set<number>();
  for (const x of cells) {
    if (!fresh.has(x.r)) {
      data[x.r] = [...data[x.r]];
      style[x.r] = [...style[x.r]];
      fresh.add(x.r);
    }
    if (x.v !== undefined) data[x.r][x.c] = x.v;
    if (x.s !== undefined) style[x.r][x.c] = x.s;
  }
  return { ...s, data, style };
};
