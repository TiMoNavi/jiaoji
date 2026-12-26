"use client";

import type { useDocumentContent, useDocumentRefs } from "./model-state";
import type { documentFocus, editCommands, listCommands } from "./commands";
import { MARKS } from "./model";
import { isMenuKey, useContextMenu } from "../editing/context-menu";
import { fromClipboard } from "../editing/clipboard";
import { MOD } from "../editing/keys";
import type { DocumentEditorState } from "./state";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";

export function markdownCommands(
  refs: ReturnType<typeof useDocumentRefs>,
  content: ReturnType<typeof useDocumentContent>,
  lists: ReturnType<typeof listCommands>,
) {
  const { ed } = refs;
  const { near } = content;
  const { list } = lists;
  const markdown = () => {
    const el = ed.current;
    const s = window.getSelection();
    if (!el || !s?.isCollapsed || !s.anchorNode || near("li")) return;
    let top: Node = s.anchorNode;
    while (top.parentNode && top.parentNode !== el) top = top.parentNode;
    const blk = near("p, div, h1, h2, h3, blockquote");
    const r = document.createRange();
    if (blk) r.setStart(blk, 0);
    else r.setStartBefore(top);
    r.setEnd(s.anchorNode, s.anchorOffset);
    const before = r.toString().replace(/\u00a0/g, " ");
    const to = before.endsWith(" ") ? MARKS[before.slice(0, -1)] : undefined;
    if (!to) return;
    s.removeAllRanges();
    s.addRange(r);
    document.execCommand("delete");
    if (to === "ul" || to === "ol" || to === "check") list(to);
    else document.execCommand("formatBlock", false, `<${to}>`);
  };
  return { markdown };
}

export function useDocContext(refs: ReturnType<typeof useDocumentRefs>) {
  const { ed } = refs;
  const ctx = useContextMenu<"doc">();
  const wordAt = (x: number, y: number) => {
    const s = window.getSelection();
    if (!s) return;
    const inSel =
      !s.isCollapsed &&
      s.rangeCount > 0 &&
      [...s.getRangeAt(0).getClientRects()].some(
        (r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom,
      );
    if (inSel) return;
    const r = document.caretRangeFromPoint?.(x, y);
    if (!r || !ed.current?.contains(r.startContainer)) return;
    s.removeAllRanges();
    s.addRange(r);
    if (
      /\S/.test(r.startContainer.textContent?.[r.startOffset] ?? "") ||
      /\S/.test(r.startContainer.textContent?.[r.startOffset - 1] ?? "")
    ) {
      s.modify("move", "forward", "character");
      s.modify("move", "backward", "word");
      s.modify("extend", "forward", "word");
    }
  };
  return { ctx, wordAt };
}

export function textCommands(
  focus: ReturnType<typeof documentFocus>,
  commands: ReturnType<typeof editCommands>,
  refs: ReturnType<typeof useDocumentRefs>,
  lists: ReturnType<typeof listCommands>,
) {
  const { announce, restore } = focus;
  const { changed, block } = commands;
  const { st } = refs;
  const { list } = lists;
  const paste = async () => {
    const text = await fromClipboard();
    if (text === null)
      return announce(`Press ${MOD}V to paste – the browser keeps the clipboard to itself here`);
    restore();
    document.execCommand("insertText", false, text);
    changed();
  };
  const turnText = () => {
    if (st.ul || st.ol || st.check) list(st.check ? "check" : st.ol ? "ol" : "ul");
    else block("p");
  };
  return { paste, turnText };
}

function commandForKey(shell: DocumentEditorState, e: ReactKeyboardEvent<HTMLDivElement>) {
  const { run } = shell.commands;
  const { openLink } = shell.links;
  const { code } = shell.codeStyle;
  const { list } = shell.lists;
  const k = e.key.toLowerCase();
  const act = !e.shiftKey
    ? (
        {
          b: () => run("bold"),
          i: () => run("italic"),
          u: () => run("underline"),
          k: () => openLink(true),
          e: code,
        } as Record<string, () => void>
      )[k]
    : (
        {
          Digit7: () => list("ol"),
          Digit8: () => list("ul"),
          Digit9: () => list("check"),
          KeyX: () => run("strikeThrough"),
        } as Record<string, () => void>
      )[e.code];
  return act;
}

function openDocumentMenu(shell: DocumentEditorState, e: ReactKeyboardEvent<HTMLDivElement>) {
  const { ctx } = shell.context;
  const { ed } = shell.refs;
  e.preventDefault();
  const s = window.getSelection();
  const r = s?.rangeCount ? s.getRangeAt(0).getBoundingClientRect() : null;
  if (r && (r.width || r.height)) ctx.open(r.left, r.bottom + 4, "doc", ed.current);
  else ctx.openOn(ed.current, "doc", ed.current);
}

export function docKey(shell: DocumentEditorState, e: ReactKeyboardEvent<HTMLDivElement>) {
  const { near } = shell.content;
  const { toggleDone } = shell.marks;
  const { changed } = shell.commands;
  const mod = e.metaKey || e.ctrlKey;
  if (isMenuKey(e)) return openDocumentMenu(shell, e);
  if (mod && !e.altKey) {
    const act = commandForKey(shell, e);
    if (act) {
      // Ours, not the shell's (⌘K is its search everywhere else)
      e.preventDefault();
      e.stopPropagation();
      return act();
    }
    if (e.key === "Enter") {
      const li = near("ul[data-check] > li");
      if (li) {
        e.preventDefault();
        toggleDone(li);
      }
    }
    return;
  }
  // Tab nests a list item, Shift Tab takes it back out – outside a list Tab moves on as usual
  if (e.key === "Tab" && near("li")) {
    e.preventDefault();
    const wasCheck = !!near("ul[data-check]");
    document.execCommand(e.shiftKey ? "outdent" : "indent");
    if (wasCheck) near("ul")?.setAttribute("data-check", "");
    changed();
  }
}

export function onDocInput(shell: DocumentEditorState, e: { nativeEvent: Event }) {
  const { markdown } = shell.markdownEntry;
  const { near } = shell.content;
  const { changed } = shell.commands;
  const ie = e.nativeEvent as InputEvent;
  if (ie.inputType === "insertText" && ie.data === " ") markdown();
  // A new item of a checklist starts unchecked
  if (ie.inputType === "insertParagraph") near("ul[data-check] > li")?.removeAttribute("data-done");
  changed();
}

export function onDocPointer(shell: DocumentEditorState, e: ReactPointerEvent<HTMLDivElement>) {
  const { toggleDone } = shell.marks;
  // The box in front of a checklist item ticks it
  const li = (e.target as HTMLElement).closest<HTMLElement>("ul[data-check] > li");
  if (!li) return;
  const box = li.getBoundingClientRect();
  if (e.clientX - box.left < 22 && e.clientY - box.top < 22) {
    e.preventDefault();
    toggleDone(li);
  }
}
