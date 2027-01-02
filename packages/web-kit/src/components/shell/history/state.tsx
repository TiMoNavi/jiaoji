"use client";

import { historySections, useChats, useFolders, useHistoryNotices } from "./use-history";
import { useChatPosition, useDragPreview, useReorderChat, useReorderFolder } from "./drag";
import { useChatActions, useChatKeys, useFolderActions } from "./actions";
import { useAlignHistoryMenu, useCloseHistoryMenu, useHistoryMenu } from "./use-menu";
import type { ShellChat } from "../contracts";
import type { RefObject } from "react";

export function useHistoryState(props: HistoryProps) {
  const options = historyDefaults(props);
  const items = useChats(options);
  const pointer = useChatPosition();
  const projectsState = useFolders(options);
  const notices = useHistoryNotices();
  const actions = useChatActions(items, notices);
  const moving = useReorderChat(pointer, items, projectsState);
  const folderDrop = useReorderFolder(projectsState);
  const folderActions = useFolderActions(projectsState, items);
  const dragging = useDragPreview(items, pointer, projectsState);
  const location = useHistoryMenu(options, items);
  useAlignHistoryMenu(notices, items, options);
  useCloseHistoryMenu(items, notices, location, options);
  const shortcuts = useChatKeys(items, actions);
  const sections = historySections(projectsState, items);
  return {
    items,
    folderActions,
    projectsState,
    options,
    notices,
    actions,
    pointer,
    shortcuts,
    dragging,
    moving,
    location,
    folderDrop,
    sections,
  };
}

export type HistoryState = ReturnType<typeof useHistoryState>;

export type HistoryProps = {
  chats: ShellChat[];
  projects: string[];
  rail: boolean;
  /** The chats outside every project, under Chats – off while one project is picked */
  loose?: boolean;
  active?: string;
  side: RefObject<HTMLElement | null>;
  app: RefObject<HTMLDivElement | null>;
  onOpen: (chat: ShellChat) => void;
  /** Opens a project's own page */
  onOpenFolder: (name: string) => void;
};

export function historyDefaults(props: HistoryProps) {
  return { ...props, showLoose: props.loose ?? true };
}
