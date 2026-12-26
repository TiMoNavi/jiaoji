"use client";

import type { SheetProps } from "./state";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { shown, toModel } from "./cells";
import { COL_W, NUM_W, box, type Sel, type SheetModel } from "./model";
import type { Clip } from "./measure";
import { makeEval } from "./evaluation";

export function useTableState(options: SheetProps) {
  const { table, meta, memo } = options;
  const uid = useId().replace(/:/g, "");
  const grid = useRef<HTMLTableElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const cellInput = useRef<HTMLInputElement>(null);
  const barInput = useRef<HTMLInputElement>(null);
  const [sheet, setSheet] = useState(() => toModel(table, meta));
  const hist = useRef<{ past: SheetModel[]; future: SheetModel[] }>({ past: [], future: [] });
  const [sel, setSel] = useState<Sel>(memo?.sel ?? { r: 1, c: 0, r2: 1, c2: 0 });
  return { uid, grid, wrap, cellInput, barInput, sheet, setSheet, hist, sel, setSel };
}

export function useSheetEditor() {
  const [edit, setEdit] = useState<{
    r: number;
    c: number;
    text: string;
    mode: "enter" | "edit";
    from: "cell" | "bar";
  } | null>(null);
  const editRef = useRef(edit);
  editRef.current = edit;
  const [nameBox, setNameBox] = useState<string | null>(null);
  return { edit, setEdit, editRef, nameBox, setNameBox };
}

export function useSheetPointer() {
  const [fill, setFill] = useState<{ r: number; c: number } | null>(null);
  const fillRef = useRef(fill);
  fillRef.current = fill;
  const drag = useRef<null | "cells" | "cols" | "rows" | "fill">(null);
  const clip = useRef<Clip | null>(null);
  const clipDone = useRef(false);
  const [said, setSaid] = useState("");
  return { fill, setFill, fillRef, drag, clip, clipDone, said, setSaid };
}

export function sheetCells(tableState: ReturnType<typeof useTableState>) {
  const { sheet, uid, sel } = tableState;
  const R = sheet.data.length + 4;
  const C = (sheet.data[0]?.length ?? 1) + 2;
  const get = (r: number, c: number) => sheet.data[r]?.[c] ?? "";
  const styleOf = (r: number, c: number) => sheet.style[r]?.[c];
  const boldOf = (r: number, c: number) => styleOf(r, c)?.bold ?? r === 0;
  const value = useMemo(() => makeEval((r, c) => sheet.data[r]?.[c] ?? ""), [sheet.data]);
  const display = (r: number, c: number) => shown(get(r, c), value(r, c), styleOf(r, c)?.format);
  const wOf = (c: number) => sheet.widths[c] ?? COL_W;
  const xOf = (c: number) => {
    let x = NUM_W;
    for (let i = 0; i < c; i++) x += wOf(i);
    return x;
  };
  const cellId = (r: number, c: number) => `${uid}-${r}-${c}`;
  const b = box(sel);
  return { R, C, get, styleOf, boldOf, value, display, wOf, xOf, cellId, b };
}

export function useRememberSelection(
  tableState: ReturnType<typeof useTableState>,
  options: SheetProps,
) {
  const { sel } = tableState;
  const { onMemo } = options;
  // The selection is still there when you come back to the tab
  const selRef = useRef(sel);
  selRef.current = sel;
  const memoRef = useRef(onMemo);
  memoRef.current = onMemo;
  useEffect(() => () => memoRef.current({ sel: selRef.current }), []);
}
