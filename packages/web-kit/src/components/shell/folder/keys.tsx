"use client";

import type { FolderState } from "./state";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { isMenuKey } from "../editing/context-menu";

function entryKeys(shell: FolderState, e: ReactKeyboardEvent<HTMLDivElement>) {
  const { current } = shell.visible;
  const { setRenaming } = shell.userState;
  const { duplicate } = shell.duplicateActions;
  const { trash } = shell.trashActions;
  const { copyNames } = shell.selection;
  const { newFolder } = shell.newActions;
  const { setView } = shell.pathState;
  const mod = e.metaKey || e.ctrlKey;
  const key = e.key;
  if (key === "F2" && current) {
    e.preventDefault();
    return setRenaming(current.name);
  }
  if (mod && !e.shiftKey && key.toLowerCase() === "d") {
    e.preventDefault();
    return duplicate();
  }
  if (mod && key === "Backspace") {
    e.preventDefault();
    return trash();
  }
  if (mod && !e.shiftKey && key.toLowerCase() === "c") {
    e.preventDefault();
    return copyNames();
  }
  if (mod && e.shiftKey && key.toLowerCase() === "n") {
    e.preventDefault();
    return newFolder();
  }
  if (mod && (key === "1" || key === "2")) {
    e.preventDefault();
    return setView(key === "1" ? "list" : "icons");
  }
}

function previewKeys(shell: FolderState, e: ReactKeyboardEvent<HTMLDivElement>) {
  const { current } = shell.visible;
  const { setLook, look } = shell.userState;
  const { announce } = shell.move;
  const key = e.key;
  if (key === " ") {
    e.preventDefault();
    if (!current) return;
    setLook((l) => !l);
    return announce(look ? "Quick Look closed" : `Quick Look: ${current.name}`);
  }
  if (key === "Escape" && look) {
    e.preventDefault();
    e.stopPropagation();
    setLook(false);
    return announce("Quick Look closed");
  }
}

function browseKeys(shell: FolderState, e: ReactKeyboardEvent<HTMLDivElement>) {
  const { current, names } = shell.visible;
  const { open, goUp, goBack, goFwd } = shell.routing;
  const { setSel } = shell.userState;
  const { announce } = shell.move;
  const { searchRef } = shell.pathState;
  const mod = e.metaKey || e.ctrlKey;
  const key = e.key;
  if (key === "Enter" || (mod && key === "ArrowDown") || (mod && key.toLowerCase() === "o")) {
    e.preventDefault();
    if (current) open(current);
    return;
  }
  if (mod && key === "ArrowUp") {
    e.preventDefault();
    return goUp();
  }
  if (mod && (key === "[" || key === "]")) {
    e.preventDefault();
    return key === "[" ? goBack() : goFwd();
  }
  if (mod && key.toLowerCase() === "a") {
    e.preventDefault();
    setSel(names);
    return announce(`${names.length} selected`);
  }
  if (mod && key.toLowerCase() === "f") {
    e.preventDefault();
    return searchRef.current?.focus();
  }
}

function selectionKeys(shell: FolderState, e: ReactKeyboardEvent<HTMLDivElement>) {
  const { view } = shell.pathState;
  const { perRow, moveBy } = shell.movement;
  const { names } = shell.visible;
  const { typed } = shell.userState;
  const { pick } = shell.selection;
  const mod = e.metaKey || e.ctrlKey;
  const key = e.key;
  const grid = view === "icons";
  const step = (
    {
      ArrowDown: grid ? perRow() : 1,
      ArrowUp: grid ? -perRow() : -1,
      ...(grid ? { ArrowRight: 1, ArrowLeft: -1 } : {}),
    } as Record<string, number>
  )[key];
  if (step) {
    e.preventDefault();
    return moveBy(step, e.shiftKey);
  }
  if (key === "Home" || key === "End") {
    e.preventDefault();
    return moveBy(key === "Home" ? -names.length : names.length, e.shiftKey);
  }
  // Type the start of a name to jump to it
  if (key.length === 1 && !mod && !e.altKey && key !== " ") {
    const t = Date.now() - typed.current.at > 700 ? key : typed.current.text + key;
    typed.current = { text: t, at: Date.now() };
    const hit = names.find((n) => n.toLowerCase().startsWith(t.toLowerCase()));
    if (hit) pick(hit, {});
  }
}

function openRowMenu(shell: FolderState, e: ReactKeyboardEvent<HTMLDivElement>) {
  const { cur } = shell.userState;
  const { optId } = shell.visible;
  const { ctx } = shell.context;
  const { listRef } = shell.pathState;
  e.preventDefault();
  const el = cur ? document.getElementById(optId(cur)) : null;
  return ctx.openOn(el ?? listRef.current, el ? "item" : "space", listRef.current);
}

export function onListKey(shell: FolderState, e: ReactKeyboardEvent<HTMLDivElement>) {
  if ((e.target as HTMLElement).closest("input")) return;
  if (isMenuKey(e)) return openRowMenu(shell, e);
  entryKeys(shell, e);
  if (e.defaultPrevented) return;
  previewKeys(shell, e);
  if (e.defaultPrevented) return;
  browseKeys(shell, e);
  if (!e.defaultPrevented) selectionKeys(shell, e);
}
