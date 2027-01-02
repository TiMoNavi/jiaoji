"use client";

import type { historyDefaults } from "./state";
import { useRef, useState } from "react";
import { useToast } from "../common/feedback";

export function useChats(options: ReturnType<typeof historyDefaults>) {
  const { chats } = options;
  const [list, setList] = useState(chats);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<{
    id: string;
    left: number;
    below: number;
    above: number;
  } | null>(null);
  return { list, setList, renaming, setRenaming, menu, setMenu };
}

export function useFolders(options: ReturnType<typeof historyDefaults>) {
  const { projects } = options;
  // The projects as folders, in their own order; pinned ones move up under Pinned
  const [folders, setFolders] = useState(() => projects.map((name) => ({ name, pinned: false })));
  // Folders that are open – the first one to start with
  const [openFolders, setOpenFolders] = useState(() => new Set(projects.slice(0, 1)));
  const [dropFolder, setDropFolder] = useState<string | null>(null);
  const [renamingFolder, setRenamingFolder] = useState<string | null>(null);
  const toggleFolder = (name: string, open?: boolean) =>
    setOpenFolders((set) => {
      const next = new Set(set);
      if (open ?? !next.has(name)) next.add(name);
      else next.delete(name);
      return next;
    });
  return {
    folders,
    setFolders,
    openFolders,
    setOpenFolders,
    dropFolder,
    setDropFolder,
    renamingFolder,
    setRenamingFolder,
    toggleFolder,
  };
}

export function useHistoryNotices() {
  const panel = useRef<HTMLDivElement>(null);
  const [toast, showToast] = useToast();
  return { panel, toast, showToast };
}

export function historySections(
  projectsState: ReturnType<typeof useFolders>,
  items: ReturnType<typeof useChats>,
) {
  const { folders } = projectsState;
  const { list, menu } = items;
  const folderNames = folders.map((f) => f.name);
  const pinnedChats = list.filter((c) => c.pinned);
  const pinnedFolders = folders.filter((f) => f.pinned);
  const otherFolders = folders.filter((f) => !f.pinned);
  const loose = list.filter((c) => !c.pinned && !(c.folder && folderNames.includes(c.folder)));
  const open = menu && list.find((c) => c.id === menu.id);
  const openFolder = menu?.id.startsWith("folder:")
    ? folders.find((f) => `folder:${f.name}` === menu.id)
    : undefined;
  return { folderNames, pinnedChats, pinnedFolders, otherFolders, loose, open, openFolder };
}
