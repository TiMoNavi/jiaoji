"use client";

import type { sheetCells } from "./use-grid";
import type { sheetTools } from "./toolbar";
import { type CtxItem, useContextMenu } from "../editing/context-menu";
import type { MenuItem } from "../menus/items";
import type { SheetState } from "./state";
import {
  ClipboardIcon,
  ColumnDeleteIcon,
  Copy01Icon,
  Delete02Icon,
  EraserIcon,
  InsertColumnLeftIcon,
  InsertColumnRightIcon,
  InsertRowDownIcon,
  InsertRowUpIcon,
  PlusSignIcon,
  RowDeleteIcon,
  Scissor01Icon,
  SortingAZ01Icon,
  SortingZA01Icon,
  TextBoldIcon,
  TextFontIcon,
} from "@hugeicons/core-free-icons";
import { MOD } from "../editing/keys";
import { fromClipboard, toClipboard } from "../editing/clipboard";
import { NUM_FMT } from "./cells";
import type { ShellNumberFormat } from "../canvas/content";

export function useSheetMenu(
  cells: ReturnType<typeof sheetCells>,
  tools: ReturnType<typeof sheetTools>,
) {
  const { b } = cells;
  const { back } = tools;
  /* Right-click: a cell, letter or number outside the selection gets selected first – like Excel */
  const ctx = useContextMenu<"cells">();
  const within = (r: number, c: number) => r >= b.r1 && r <= b.r2 && c >= b.c1 && c <= b.c2;
  const withFocus = (items: MenuItem[]) =>
    items.map((i) => ({ ...i, onSelect: () => (i.onSelect?.(), back()) }));
  return { ctx, within, withFocus };
}

function clipboardMenu(shell: SheetState): CtxItem[] {
  const { copyText } = shell.copy;
  const { clip } = shell.pointerState;
  const { announce } = shell.changes;
  const { pasteText } = shell.paste;
  return [
    {
      label: "Cut",
      icon: Scissor01Icon,
      keys: `${MOD}X`,
      onSelect: () => toClipboard(copyText(true)),
    },
    {
      label: "Copy",
      icon: Copy01Icon,
      keys: `${MOD}C`,
      onSelect: () => toClipboard(copyText(false)),
    },
    {
      label: "Paste",
      icon: ClipboardIcon,
      keys: `${MOD}V`,
      onSelect: async () => {
        const t = await fromClipboard();
        if (t === null && !clip.current)
          return announce(
            `Press ${MOD}V to paste – the browser keeps the clipboard to itself here`,
          );
        pasteText(t ?? clip.current?.text ?? "");
      },
    },
  ];
}

function insertMenu(shell: SheetState): CtxItem[] {
  const { insert } = shell.insertions;
  return [
    {
      label: "Insert",
      icon: PlusSignIcon,
      divider: true,
      submenu: [
        { label: "Row above", icon: InsertRowUpIcon, onSelect: () => insert("row") },
        { label: "Row below", icon: InsertRowDownIcon, onSelect: () => insert("row", true) },
        {
          label: "Column left",
          icon: InsertColumnLeftIcon,
          divider: true,
          onSelect: () => insert("col"),
        },
        { label: "Column right", icon: InsertColumnRightIcon, onSelect: () => insert("col", true) },
      ],
    },
  ];
}

function deleteMenu(shell: SheetState): CtxItem[] {
  const { clearSel } = shell.formats;
  const { b } = shell.cells;
  const { remove } = shell.deletions;
  return [
    {
      label: "Delete",
      icon: Delete02Icon,
      submenu: [
        { label: "Clear contents", icon: EraserIcon, keys: "⌫", onSelect: clearSel },
        {
          label: b.r1 === b.r2 ? "Delete row" : "Delete rows",
          icon: RowDeleteIcon,
          divider: true,
          onSelect: () => remove("row"),
        },
        {
          label: b.c1 === b.c2 ? "Delete column" : "Delete columns",
          icon: ColumnDeleteIcon,
          onSelect: () => remove("col"),
        },
      ],
    },
  ];
}

function sortMenu(shell: SheetState): CtxItem[] {
  const { L } = shell.tools;
  const { sort } = shell.insertions;
  return [
    {
      label: "Sort",
      icon: SortingAZ01Icon,
      submenu: [
        { label: `A to Z by ${L}`, icon: SortingAZ01Icon, onSelect: () => sort(1) },
        { label: `Z to A by ${L}`, icon: SortingZA01Icon, onSelect: () => sort(-1) },
      ],
    },
  ];
}

function formatMenu(shell: SheetState): CtxItem[] {
  const { boldOf } = shell.cells;
  const { sel } = shell.tableState;
  const { toggleBold, setFormat } = shell.formats;
  const { fmt } = shell.summary;
  return [
    {
      label: "Format",
      icon: TextFontIcon,
      submenu: [
        {
          label: "Bold",
          icon: TextBoldIcon,
          keys: `${MOD}B`,
          checked: boldOf(sel.r, sel.c),
          onSelect: toggleBold,
        },
        ...(Object.keys(NUM_FMT) as ShellNumberFormat[]).map((f, i) => ({
          label: NUM_FMT[f].label,
          icon: NUM_FMT[f].icon,
          checked: f === fmt,
          divider: i === 0,
          onSelect: () => setFormat(f),
        })),
      ],
    },
  ];
}

export function sheetMenu(shell: SheetState) {
  return [
    ...clipboardMenu(shell),
    ...insertMenu(shell),
    ...deleteMenu(shell),
    ...sortMenu(shell),
    ...formatMenu(shell),
  ];
}
