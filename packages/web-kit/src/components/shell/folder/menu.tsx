"use client";

import type { sortActions } from "./sorting";
import { type CtxItem, useContextMenu } from "../editing/context-menu";
import type { FolderState } from "./state";
import type { Entry } from "./entries";
import {
  ArrowUpRight01Icon,
  Copy01Icon,
  Copy02Icon,
  CursorTextIcon,
  Delete02Icon,
  FolderAddIcon,
  FolderOpenIcon,
  GridViewIcon,
  ListViewIcon,
  PencilEdit01Icon,
  Sorting05Icon,
  ViewIcon,
} from "@hugeicons/core-free-icons";
import { MOD, SHIFT } from "../editing/keys";

export function useFolderMenu(sorting: ReturnType<typeof sortActions>) {
  const { sortItems } = sorting;
  /* Right-click: on an item (selected first, unless it already is) or on the empty space around them – like Finder */
  const ctx = useContextMenu<"item" | "space">();
  const sortMenu: CtxItem[] = sortItems.map((i) => ({
    label: i.label,
    icon: i.icon!,
    checked: i.checked,
    divider: i.divider,
    onSelect: i.onSelect,
  }));
  return { ctx, sortMenu };
}

function openEntryActions(shell: FolderState, one: Entry | undefined): CtxItem[] {
  const { open, openInTab } = shell.routing;
  const { setCur, setLook } = shell.userState;
  return [
    {
      label: "Open",
      icon: FolderOpenIcon,
      keys: "↵",
      disabled: !one,
      onSelect: () => one && open(one),
    },
    {
      label: "Open in new tab",
      icon: ArrowUpRight01Icon,
      disabled: !one,
      onSelect: () => one && openInTab(one),
    },
    {
      label: "Quick Look",
      icon: ViewIcon,
      keys: "Space",
      disabled: !one,
      onSelect: () => one && (setCur(one.name), setLook(true)),
    },
  ];
}

function editEntryActions(shell: FolderState, one: Entry | undefined, picked: string[]): CtxItem[] {
  const { copyNames } = shell.selection;
  const { setRenaming } = shell.userState;
  const { duplicate } = shell.duplicateActions;
  const { trash } = shell.trashActions;
  return [
    {
      label: picked.length === 1 ? "Copy name" : "Copy names",
      icon: Copy01Icon,
      keys: `${MOD}C`,
      divider: true,
      onSelect: copyNames,
    },
    {
      label: "Rename",
      icon: PencilEdit01Icon,
      keys: "F2",
      disabled: !one,
      onSelect: () => one && setRenaming(one.name),
    },
    { label: "Duplicate", icon: Copy02Icon, keys: `${MOD}D`, onSelect: duplicate },
    {
      label: "Move to trash",
      icon: Delete02Icon,
      keys: `${MOD}⌫`,
      danger: true,
      divider: true,
      onSelect: trash,
    },
  ];
}

function folderBackgroundMenu(shell: FolderState): { label: string; items: CtxItem[] } {
  const { crumbs } = shell.headings;
  const { newFolder } = shell.newActions;
  const { view, setView } = shell.pathState;
  const { sortMenu } = shell.context;
  const { names } = shell.visible;
  const { setSel } = shell.userState;
  const { announce } = shell.move;
  return {
    label: crumbs[crumbs.length - 1],
    items: [
      { label: "New folder", icon: FolderAddIcon, keys: `${SHIFT}${MOD}N`, onSelect: newFolder },
      {
        label: "View as list",
        icon: ListViewIcon,
        keys: `${MOD}1`,
        checked: view === "list",
        divider: true,
        onSelect: () => setView("list"),
      },
      {
        label: "View as icons",
        icon: GridViewIcon,
        keys: `${MOD}2`,
        checked: view === "icons",
        onSelect: () => setView("icons"),
      },
      { label: "Sort by", icon: Sorting05Icon, submenu: sortMenu },
      {
        label: "Select all",
        icon: CursorTextIcon,
        keys: `${MOD}A`,
        divider: true,
        disabled: !names.length,
        onSelect: () => (setSel(names), announce(`${names.length} selected`)),
      },
    ],
  };
}

export function folderMenu(
  shell: FolderState,
  kind: "item" | "space",
): { label: string; items: CtxItem[] } {
  const { targets } = shell.actions;
  const { items } = shell.visible;
  const picked = targets();
  const one = picked.length === 1 ? items.find((e) => e.name === picked[0]) : undefined;
  if (kind === "item" && picked.length)
    return {
      label: one?.name ?? `${picked.length} items`,
      items: [...openEntryActions(shell, one), ...editEntryActions(shell, one, picked)],
    };
  return folderBackgroundMenu(shell);
}
