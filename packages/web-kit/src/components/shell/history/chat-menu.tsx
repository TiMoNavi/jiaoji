"use client";

import type { HistoryState } from "./state";
import type { ShellChat } from "../contracts";
import type { MenuItem } from "../menus/items";
import {
  Archive02Icon,
  BubbleChatIcon,
  Copy01Icon,
  File02Icon,
  Folder01Icon,
  FolderOpenIcon,
  Link01Icon,
  ListViewIcon,
  PencilEdit02Icon,
  PinIcon,
  PinOffIcon,
  Share08Icon,
  SquareArrowUpRight02Icon,
  ViewIcon,
} from "@hugeicons/core-free-icons";

function editChat(shell: HistoryState, chat: ShellChat): MenuItem[] {
  const { setRenaming } = shell.items;
  const { togglePin, update } = shell.actions;
  return [
    {
      label: "Rename",
      icon: PencilEdit02Icon,
      shortcut: "⌥⌘R",
      onSelect: () => setRenaming(chat.id),
    },
    {
      label: chat.pinned ? "Unpin" : "Pin",
      icon: chat.pinned ? PinOffIcon : PinIcon,
      shortcut: "⌥⌘P",
      onSelect: () => togglePin(chat),
    },
    {
      label: chat.unread ? "Mark as read" : "Mark as unread",
      icon: ViewIcon,
      shortcut: "⇧⌘U",
      onSelect: () => update(chat.id, { unread: !chat.unread }),
    },
  ];
}

function moveChat(shell: HistoryState, chat: ShellChat): MenuItem[] {
  const { folders, toggleFolder } = shell.projectsState;
  const { update } = shell.actions;
  return [
    {
      label: "Project",
      icon: Folder01Icon,
      submenu: [
        ...folders.map(({ name }) => ({
          label: name,
          icon: FolderOpenIcon,
          checked: chat.folder === name,
          onSelect: () => {
            update(chat.id, { folder: name });
            if (!chat.pinned) toggleFolder(name, true);
          },
        })),
        {
          label: "No project",
          divider: true,
          checked: !chat.folder,
          onSelect: () => update(chat.id, { folder: undefined }),
        },
      ],
    },
  ];
}

function placeChat(shell: HistoryState, chat: ShellChat): MenuItem[] {
  const { togglePin } = shell.actions;
  return [
    {
      label: "Section",
      icon: ListViewIcon,
      submenu: [
        {
          label: "Pinned",
          icon: PinIcon,
          checked: !!chat.pinned,
          onSelect: () => !chat.pinned && togglePin(chat),
        },
        {
          label: "Chats",
          icon: BubbleChatIcon,
          checked: !chat.pinned,
          onSelect: () => chat.pinned && togglePin(chat),
        },
      ],
    },
  ];
}

function shareChat(shell: HistoryState, chat: ShellChat): MenuItem[] {
  const { copy } = shell.actions;
  return [
    {
      label: "Share",
      icon: Share08Icon,
      divider: true,
      onSelect: () => copy(`${location.origin}/chat/${chat.id}`, "Share link copied"),
    },
    {
      label: "Copy",
      icon: Copy01Icon,
      submenu: [
        {
          label: "Copy link",
          icon: Link01Icon,
          onSelect: () => copy(`${location.origin}/chat/${chat.id}`, "Link copied"),
        },
        {
          label: "Copy as Markdown",
          icon: File02Icon,
          onSelect: () => copy(`# ${chat.title}`, "Chat copied as Markdown"),
        },
        {
          label: "Copy chat ID",
          icon: Copy01Icon,
          onSelect: () => copy(chat.id, "Chat ID copied"),
        },
      ],
    },
  ];
}

function finishChat(shell: HistoryState, chat: ShellChat): MenuItem[] {
  const { showToast } = shell.notices;
  const { archive } = shell.actions;
  return [
    {
      label: "Open in new window",
      icon: SquareArrowUpRight02Icon,
      divider: true,
      onSelect: () => showToast("Opening in a new window"),
    },
    {
      label: "Archive",
      icon: Archive02Icon,
      shortcut: "⇧⌘A",
      divider: true,
      onSelect: () => archive(chat),
    },
  ];
}

export function chatItems(shell: HistoryState, chat: ShellChat): MenuItem[] {
  return [
    ...editChat(shell, chat),
    ...moveChat(shell, chat),
    ...placeChat(shell, chat),
    ...shareChat(shell, chat),
    ...finishChat(shell, chat),
  ];
}
