"use client";

import type { useChats, useFolders, useHistoryNotices } from "./use-history";
import type { ShellChat } from "../contracts";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";

export function useChatActions(
  items: ReturnType<typeof useChats>,
  notices: ReturnType<typeof useHistoryNotices>,
) {
  const { setList } = items;
  const { showToast } = notices;
  const update = (id: string, change: Partial<ShellChat>) =>
    setList((l) => l.map((c) => (c.id === id ? { ...c, ...change } : c)));
  const togglePin = (chat: ShellChat) => {
    // A newly pinned chat goes to the end of the pinned ones, an unpinned one to the top of the rest
    setList((l) => {
      const rest = l.filter((c) => c.id !== chat.id);
      const moved = { ...chat, pinned: !chat.pinned };
      const at = moved.pinned
        ? rest.filter((c) => c.pinned).length
        : rest.findIndex((c) => !c.pinned);
      rest.splice(at < 0 ? rest.length : at, 0, moved);
      return rest;
    });
  };
  const archive = (chat: ShellChat) => {
    setList((l) => l.filter((c) => c.id !== chat.id));
    showToast(`“${chat.title}” archived`);
  };
  const copy = (text: string, done: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    showToast(done);
  };

  return { update, togglePin, archive, copy };
}

export function useFolderActions(
  projectsState: ReturnType<typeof useFolders>,
  items: ReturnType<typeof useChats>,
) {
  const { setFolders, setRenamingFolder, folders, setOpenFolders } = projectsState;
  const { setList } = items;
  const togglePinFolder = (name: string) =>
    setFolders((f) => {
      const moving = f.find((x) => x.name === name);
      if (!moving) return f;
      const rest = f.filter((x) => x.name !== name);
      const moved = { ...moving, pinned: !moving.pinned };
      const at = moved.pinned
        ? rest.filter((x) => x.pinned).length
        : rest.findIndex((x) => !x.pinned);
      rest.splice(at < 0 ? rest.length : at, 0, moved);
      return rest;
    });

  // A folder's own menu: rename it, move it between the sections, open its page, archive its chats or remove it
  const renameFolder = (from: string, to: string) => {
    const name = to.trim();
    setRenamingFolder(null);
    if (!name || name === from || folders.some((f) => f.name === name)) return;
    setFolders((f) => f.map((x) => (x.name === from ? { ...x, name } : x)));
    setList((l) => l.map((c) => (c.folder === from ? { ...c, folder: name } : c)));
    setOpenFolders((set) => new Set([...set].map((x) => (x === from ? name : x))));
  };
  return { togglePinFolder, renameFolder };
}

export function useChatKeys(
  items: ReturnType<typeof useChats>,
  actions: ReturnType<typeof useChatActions>,
) {
  const { renaming, setRenaming } = items;
  const { togglePin, update, archive } = actions;
  // The menu's shortcuts work on the focused row
  const onKey = (chat: ShellChat) => (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!e.metaKey || renaming) return;
    const run = e.altKey
      ? { KeyR: () => setRenaming(chat.id), KeyP: () => togglePin(chat) }[e.code]
      : e.shiftKey
        ? { KeyU: () => update(chat.id, { unread: !chat.unread }), KeyA: () => archive(chat) }[
            e.code
          ]
        : undefined;
    if (run) {
      e.preventDefault();
      run();
    }
  };
  return { onKey };
}
