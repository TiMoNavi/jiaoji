"use client";

import type { SheetState } from "./state";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { isMenuKey } from "../editing/context-menu";

function arrowKey(shell: SheetState, e: ReactKeyboardEvent<HTMLTableElement>) {
  const { jump } = shell.jumpActions;
  const { sel } = shell.tableState;
  const { extendTo, moveTo } = shell.movement;
  const mod = e.metaKey || e.ctrlKey;
  const k = e.key;
  const arrow = (
    { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] } as Record<
      string,
      [number, number]
    >
  )[k];
  if (arrow) {
    e.preventDefault();
    const [dr, dc] = arrow;
    if (e.shiftKey) {
      const [r, c] = mod ? jump(sel.r2, sel.c2, dr, dc) : [sel.r2 + dr, sel.c2 + dc];
      return extendTo(r, c);
    }
    const [r, c] = mod ? jump(sel.r, sel.c, dr, dc) : [sel.r + dr, sel.c + dc];
    return moveTo(r, c);
  }
}

function editCellKey(shell: SheetState, e: ReactKeyboardEvent<HTMLTableElement>) {
  const { sel } = shell.tableState;
  const { C } = shell.cells;
  const { moveTo } = shell.movement;
  const { startEdit } = shell.editing;
  const { clearSel } = shell.formats;
  const k = e.key;
  if (k === "Tab") {
    // At the sheet's first or last column Tab moves on to the next control, so the sheet never traps the focus
    const c = sel.c + (e.shiftKey ? -1 : 1);
    if (c < 0 || c >= C) return;
    e.preventDefault();
    return moveTo(sel.r, c);
  }
  if (k === "Enter") {
    e.preventDefault();
    return moveTo(sel.r + (e.shiftKey ? -1 : 1), sel.c);
  }
  if (k === "F2") {
    e.preventDefault();
    return startEdit("edit");
  }
  if (k === "Delete" || k === "Backspace") {
    e.preventDefault();
    return clearSel();
  }
}

function clipboardKeys(shell: SheetState, key: string) {
  const { copyText } = shell.copy;
  const { clipDone, clip } = shell.pointerState;
  const { pasteText } = shell.paste;
  if (key === "c" || key === "x") {
    // The copy event follows and fills the clipboard; where it doesn't, the Clipboard API does
    const text = copyText(key === "x");
    clipDone.current = false;
    window.setTimeout(
      () => !clipDone.current && navigator.clipboard?.writeText(text).catch(() => {}),
    );
  } else if (key === "v") {
    clipDone.current = false;
    window.setTimeout(async () => {
      if (clipDone.current) return;
      let text: string | undefined;
      try {
        text = await navigator.clipboard.readText();
      } catch {
        text = undefined;
      }
      pasteText(text ?? clip.current?.text ?? "");
    });
  }
}

function sheetCommands(shell: SheetState, e: ReactKeyboardEvent<HTMLTableElement>) {
  const { setSel, sheet } = shell.tableState;
  const { announce } = shell.changes;
  const { redo, undo } = shell.history;
  const { toggleBold } = shell.formats;
  const key = e.key.toLowerCase();
  if (key === "a") {
    e.preventDefault();
    setSel({ r: 0, c: 0, r2: sheet.data.length - 1, c2: (sheet.data[0]?.length ?? 1) - 1 });
    announce("All cells selected");
  } else if (key === "z") {
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
  } else if (key === "y") {
    e.preventDefault();
    redo();
  } else if (key === "b") {
    e.preventDefault();
    toggleBold();
  } else clipboardKeys(shell, key);
}

export function onGridKey(shell: SheetState, e: ReactKeyboardEvent<HTMLTableElement>) {
  const { grid, sel, sheet } = shell.tableState;
  const { ctx } = shell.context;
  const { cellId } = shell.cells;
  const { moveTo } = shell.movement;
  const { startEdit } = shell.editing;

  if (e.target !== grid.current) return;
  const mod = e.metaKey || e.ctrlKey;
  if (isMenuKey(e)) {
    e.preventDefault();
    return ctx.openOn(document.getElementById(cellId(sel.r, sel.c)), "cells", grid.current);
  }
  const k = e.key;
  if (k.startsWith("Arrow")) return arrowKey(shell, e);
  if (["Tab", "Enter", "F2", "Delete", "Backspace"].includes(k)) return editCellKey(shell, e);
  if (k === "Home") {
    e.preventDefault();
    return moveTo(mod ? 0 : sel.r, 0);
  }
  if (k === "End" && mod) {
    e.preventDefault();
    return moveTo(sheet.data.length - 1, (sheet.data[0]?.length ?? 1) - 1);
  }
  if (mod && !e.altKey) return sheetCommands(shell, e);
  if (k.length === 1 && !e.altKey) {
    e.preventDefault();
    startEdit("enter", k);
  }
}
