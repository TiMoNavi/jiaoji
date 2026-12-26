"use client";

import type { useDocumentContent, useDocumentRefs } from "./model-state";
import { esc, type DocBlock } from "./model";

export function documentFocus(refs: ReturnType<typeof useDocumentRefs>) {
  const { setSaid, ed, saved } = refs;
  const announce = (text: string) => {
    setSaid("");
    window.setTimeout(() => setSaid(text), 30);
  };
  /** Back into the page with the selection you had – when the focus was on the toolbar or in a menu */
  const restore = () => {
    const el = ed.current;
    if (!el) return;
    const s = window.getSelection();
    if (document.activeElement === el && s?.rangeCount && el.contains(s.anchorNode)) return;
    el.focus({ preventScroll: true });
    const r = saved.current;
    if (r && el.contains(r.startContainer) && s) {
      s.removeAllRanges();
      s.addRange(r);
    }
  };
  return { announce, restore };
}

export function editCommands(
  refs: ReturnType<typeof useDocumentRefs>,
  content: ReturnType<typeof useDocumentContent>,
  focus: ReturnType<typeof documentFocus>,
) {
  const { ed, changeRef, st } = refs;
  const { measure, near } = content;
  const { restore } = focus;
  const changed = () => {
    if (!ed.current) return;
    measure();
    changeRef.current(ed.current.innerHTML);
    document.dispatchEvent(new Event("selectionchange"));
  };
  const run = (cmd: string, value?: string) => {
    restore();
    document.execCommand(cmd, false, value);
    changed();
  };
  const block = (b: DocBlock) => {
    restore();
    if (near("li") && b !== "p")
      document.execCommand(near("ol") ? "insertOrderedList" : "insertUnorderedList");
    document.execCommand("formatBlock", false, `<${b === st.block && b !== "p" ? "p" : b}>`);
    changed();
  };
  return { changed, run, block };
}

export function listCommands(
  focus: ReturnType<typeof documentFocus>,
  content: ReturnType<typeof useDocumentContent>,
  commands: ReturnType<typeof editCommands>,
) {
  const { restore } = focus;
  const { near } = content;
  const { changed } = commands;
  const list = (kind: "ul" | "ol" | "check") => {
    restore();
    const cur = near("ul, ol");
    const isCheck = !!cur?.hasAttribute("data-check");
    if (kind === "check") {
      if (isCheck) document.execCommand("insertUnorderedList");
      else {
        if (cur?.tagName !== "UL") document.execCommand("insertUnorderedList");
        near("ul")?.setAttribute("data-check", "");
      }
    } else if (kind === "ul" && isCheck && cur) {
      cur.removeAttribute("data-check");
      cur
        .querySelectorAll(":scope > li[data-done]")
        .forEach((li) => li.removeAttribute("data-done"));
    } else {
      document.execCommand(kind === "ul" ? "insertUnorderedList" : "insertOrderedList");
      near("ol")?.removeAttribute("data-check");
    }
    changed();
  };
  return { list };
}

export function codeCommands(
  focus: ReturnType<typeof documentFocus>,
  content: ReturnType<typeof useDocumentContent>,
  commands: ReturnType<typeof editCommands>,
) {
  const { restore, announce } = focus;
  const { near } = content;
  const { changed } = commands;
  const code = () => {
    restore();
    const c = near("code");
    const s = window.getSelection();
    if (!s) return;
    if (c) {
      const r = document.createRange();
      r.selectNode(c);
      s.removeAllRanges();
      s.addRange(r);
      document.execCommand("insertText", false, c.textContent ?? "");
    } else if (!s.isCollapsed)
      document.execCommand("insertHTML", false, `<code>${esc(s.toString())}</code>`);
    else return announce("Select some text first");
    changed();
  };
  return { code };
}

export function checklistCommands(
  focus: ReturnType<typeof documentFocus>,
  refs: ReturnType<typeof useDocumentRefs>,
  commands: ReturnType<typeof editCommands>,
) {
  const { restore, announce } = focus;
  const { ed } = refs;
  const { changed } = commands;
  const clear = () => {
    restore();
    const s = window.getSelection();
    document.execCommand("removeFormat");
    document.execCommand("unlink");
    // Code isn't a format to the browser – take it out by hand
    const r = s?.rangeCount ? s.getRangeAt(0) : null;
    ed.current?.querySelectorAll("code").forEach((c) => {
      if (r && (r.intersectsNode(c) || c.contains(r.startContainer)))
        c.replaceWith(document.createTextNode(c.textContent ?? ""));
    });
    changed();
    announce("Formatting cleared");
  };
  const toggleDone = (li: HTMLElement) => {
    const on = !li.hasAttribute("data-done");
    li.toggleAttribute("data-done", on);
    changed();
    announce(on ? "Checked" : "Unchecked");
  };
  return { clear, toggleDone };
}
