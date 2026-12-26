"use client";

import { type DragEvent as ReactDragEvent, useState } from "react";
import type { useChats, useFolders } from "./use-history";

export function useChatPosition() {
  // What is being dragged: a chat (by id) or a folder (by name)
  const [drag, setDragState] = useState<{ kind: "chat" | "folder"; id: string } | null>(null);
  const setDrag = (id: string | null) => setDragState(id === null ? null : { kind: "chat", id });
  const [over, setOver] = useState<{ id: string; after: boolean } | null>(null);
  return { drag, setDragState, setDrag, over, setOver };
}

export function useReorderChat(
  pointer: ReturnType<typeof useChatPosition>,
  items: ReturnType<typeof useChats>,
  projectsState: ReturnType<typeof useFolders>,
) {
  const { drag } = pointer;
  const { setList } = items;
  const { toggleFolder } = projectsState;
  // Drop a dragged chat before or after another one – into that one's section
  const drop = (targetId: string, after: boolean) => {
    if (drag?.kind !== "chat" || drag.id === targetId) return;
    const id = drag.id;
    setList((l) => {
      const moving = l.find((c) => c.id === id);
      const target = l.find((c) => c.id === targetId);
      if (!moving || !target) return l;
      const rest = l.filter((c) => c.id !== id);
      const at = rest.findIndex((c) => c.id === targetId) + (after ? 1 : 0);
      rest.splice(at, 0, {
        ...moving,
        pinned: target.pinned,
        folder: target.pinned ? moving.folder : target.folder,
      });
      return rest;
    });
  };
  // Dropped on a folder: the chat goes to the end of that folder, which opens
  const dropInto = (name: string) => {
    if (drag?.kind !== "chat") return;
    const id = drag.id;
    setList((l) => {
      const moving = l.find((c) => c.id === id);
      if (!moving) return l;
      return [...l.filter((c) => c.id !== id), { ...moving, folder: name, pinned: false }];
    });
    toggleFolder(name, true);
  };
  return { drop, dropInto };
}

export function useReorderFolder(projectsState: ReturnType<typeof useFolders>) {
  const { setFolders } = projectsState;
  // A folder dropped before or after another one takes its place – and its section, pinned or not
  const moveFolder = (name: string, targetName: string, after: boolean) => {
    if (name === targetName) return;
    setFolders((f) => {
      const moving = f.find((x) => x.name === name);
      const target = f.find((x) => x.name === targetName);
      if (!moving || !target) return f;
      const rest = f.filter((x) => x.name !== name);
      rest.splice(rest.findIndex((x) => x.name === targetName) + (after ? 1 : 0), 0, {
        ...moving,
        pinned: target.pinned,
      });
      return rest;
    });
  };
  return { moveFolder };
}

export function useDragPreview(
  items: ReturnType<typeof useChats>,
  pointer: ReturnType<typeof useChatPosition>,
  projectsState: ReturnType<typeof useFolders>,
) {
  const { setMenu } = items;
  const { setDragState, setOver } = pointer;
  const { setDropFolder } = projectsState;
  const lift = (e: ReactDragEvent<HTMLElement>, label: string, start: () => void) => {
    const row = e.currentTarget;
    const { ghost, item } = dragImage(row);
    const box = row.getBoundingClientRect();
    e.dataTransfer.setDragImage(
      ghost,
      Math.min(e.clientX - box.left, item.offsetWidth),
      e.clientY - box.top,
    );
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", label);
    setMenu(null);
    // The browser takes the picture right after this handler – then the copy goes and the row fades in its place
    window.setTimeout(() => {
      ghost.remove();
      start();
    });
  };
  const endDrag = () => {
    setDragState(null);
    setOver(null);
    setDropFolder(null);
  };
  return { lift, endDrag };
}

function dragImage(row: HTMLElement) {
  const item = row.querySelector<HTMLElement>(".ui-as-side__item") ?? row;
  const look = getComputedStyle(item);
  const tokens = getComputedStyle(row);
  const ghost = item.cloneNode(true) as HTMLElement;
  ghost.querySelector(".ui-as-chat-folder__arrow")?.remove();
  Object.assign(ghost.style, {
    position: "fixed",
    top: "-1000px",
    left: "0",
    width: `${item.offsetWidth}px`,
    height: `${item.offsetHeight}px`,
    display: "flex",
    alignItems: "center",
    gap: look.gap,
    padding: look.padding,
    boxSizing: "border-box",
    borderRadius: "8px",
    background: tokens.getPropertyValue("--card").trim() || "#ffffff",
    border: "0",
    outline: "0",
    boxShadow: "none",
    font: look.font,
    color: look.color,
    whiteSpace: "nowrap",
    overflow: "hidden",
    pointerEvents: "none",
  });
  ghost.querySelectorAll<HTMLElement>("svg").forEach((svg) => (svg.style.flex = "none"));
  document.body.appendChild(ghost);
  return { item, ghost };
}
