"use client";

import type { DocumentEditorState } from "./state";
import type { CtxItem } from "../editing/context-menu";
import {
  CheckListIcon,
  ClipboardIcon,
  Copy01Icon,
  CursorTextIcon,
  LeftToRightListBulletIcon,
  LeftToRightListNumberIcon,
  Link01Icon,
  Scissor01Icon,
  TextBoldIcon,
  TextFontIcon,
  TextItalicIcon,
  TextSelectionIcon,
  TextUnderlineIcon,
} from "@hugeicons/core-free-icons";
import { MOD, SHIFT } from "../editing/keys";
import { DOC_BLOCKS } from "./model";

function docFormatMenu(shell: DocumentEditorState): CtxItem {
  const { st } = shell.refs;
  const { run } = shell.commands;
  return {
    label: "Format",
    icon: TextFontIcon,
    divider: true,
    submenu: [
      {
        label: "Bold",
        icon: TextBoldIcon,
        keys: `${MOD}B`,
        checked: st.bold,
        onSelect: () => run("bold"),
      },
      {
        label: "Italic",
        icon: TextItalicIcon,
        keys: `${MOD}I`,
        checked: st.italic,
        onSelect: () => run("italic"),
      },
      {
        label: "Underline",
        icon: TextUnderlineIcon,
        keys: `${MOD}U`,
        checked: st.underline,
        onSelect: () => run("underline"),
      },
    ],
  };
}

function listStyles(shell: DocumentEditorState): CtxItem[] {
  const { st } = shell.refs;
  const { list } = shell.lists;
  return [
    {
      label: "Bulleted list",
      icon: LeftToRightListBulletIcon,
      keys: `${SHIFT}${MOD}8`,
      checked: st.ul,
      divider: true,
      onSelect: () => !st.ul && list("ul"),
    },
    {
      label: "Numbered list",
      icon: LeftToRightListNumberIcon,
      keys: `${SHIFT}${MOD}7`,
      checked: st.ol,
      onSelect: () => !st.ol && list("ol"),
    },
    {
      label: "Checklist",
      icon: CheckListIcon,
      keys: `${SHIFT}${MOD}9`,
      checked: st.check,
      onSelect: () => !st.check && list("check"),
    },
  ];
}

function docBlockMenu(shell: DocumentEditorState): CtxItem {
  const { st } = shell.refs;
  const { turnText } = shell.text;
  const { block } = shell.commands;
  const inList = st.ul || st.ol || st.check;
  return {
    label: "Turn into",
    icon: TextSelectionIcon,
    submenu: [
      ...DOC_BLOCKS.map((b) => ({
        label: b.label,
        icon: b.icon,
        checked: !inList && st.block === b.id,
        onSelect: () => (b.id === "p" ? turnText() : block(b.id)),
      })),
      ...listStyles(shell),
    ],
  };
}

export function docMenu(shell: DocumentEditorState): CtxItem[] {
  const { ed } = shell.refs;
  const { run } = shell.commands;
  const { paste } = shell.text;
  const { openLink } = shell.links;
  const s = window.getSelection();
  const picked = !!s && !s.isCollapsed && !!ed.current?.contains(s.anchorNode);
  return [
    {
      label: "Cut",
      icon: Scissor01Icon,
      keys: `${MOD}X`,
      disabled: !picked,
      onSelect: () => run("cut"),
    },
    {
      label: "Copy",
      icon: Copy01Icon,
      keys: `${MOD}C`,
      disabled: !picked,
      onSelect: () => run("copy"),
    },
    { label: "Paste", icon: ClipboardIcon, keys: `${MOD}V`, onSelect: paste },
    docFormatMenu(shell),
    docBlockMenu(shell),
    {
      label: "Link…",
      icon: Link01Icon,
      keys: `${MOD}K`,
      divider: true,
      onSelect: () => openLink(true),
    },
    {
      label: "Select all",
      icon: CursorTextIcon,
      keys: `${MOD}A`,
      onSelect: () => run("selectAll"),
    },
  ];
}
