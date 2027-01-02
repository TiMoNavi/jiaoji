"use client";

import type { HistoryState } from "./state";
import type { MenuItem } from "../menus/items";
import {
  Archive02Icon,
  Cancel01Icon,
  Folder01Icon,
  FolderOpenIcon,
  ListViewIcon,
  PencilEdit02Icon,
  PinIcon,
  PinOffIcon,
} from "@hugeicons/core-free-icons";

function folderLinks(shell: HistoryState, name: string, pinned: boolean): MenuItem[] {
  const { togglePinFolder } = shell.folderActions;
  const { setRenamingFolder } = shell.projectsState;
  const { onOpenFolder } = shell.options;
  return [
    {
      label: pinned ? "Unpin" : "Pin",
      icon: pinned ? PinOffIcon : PinIcon,
      onSelect: () => togglePinFolder(name),
    },
    { label: "Rename", icon: PencilEdit02Icon, onSelect: () => setRenamingFolder(name) },
    {
      label: "Section",
      icon: ListViewIcon,
      divider: true,
      submenu: [
        {
          label: "Pinned",
          icon: PinIcon,
          checked: pinned,
          onSelect: () => !pinned && togglePinFolder(name),
        },
        {
          label: "Projects",
          icon: Folder01Icon,
          checked: !pinned,
          onSelect: () => pinned && togglePinFolder(name),
        },
      ],
    },
    { label: "Open project page", icon: FolderOpenIcon, onSelect: () => onOpenFolder(name) },
  ];
}

export function folderItems(shell: HistoryState, name: string, pinned: boolean): MenuItem[] {
  const { list, setList } = shell.items;
  const { showToast } = shell.notices;
  const { setFolders } = shell.projectsState;
  const inside = list.filter((c) => c.folder === name);
  return [
    ...folderLinks(shell, name, pinned),
    {
      label: "Archive chats",
      icon: Archive02Icon,
      divider: true,
      onSelect: () => {
        setList((l) => l.filter((c) => c.folder !== name));
        showToast(
          inside.length
            ? `${inside.length} ${inside.length === 1 ? "chat" : "chats"} archived`
            : "No chats to archive",
        );
      },
    },
    {
      label: "Remove project",
      icon: Cancel01Icon,
      divider: true,
      onSelect: () => {
        // Its chats stay – they move to the loose chats
        setFolders((f) => f.filter((x) => x.name !== name));
        setList((l) => l.map((c) => (c.folder === name ? { ...c, folder: undefined } : c)));
        showToast(`“${name}” removed`);
      },
    },
  ];
}
