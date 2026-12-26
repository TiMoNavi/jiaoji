"use client";

import { folderContents, useFolderPath, useRememberFolder, visibleEntries } from "./location";
import { moveSelection, selectFiles, useFolderFocus, useFolderSelection } from "./selection";
import { changeFolder, folderNavigation } from "./navigation";
import { addFolder, duplicateEntry, folderChanges, removeEntries, useRenameEntry } from "./changes";
import { columnHeadings, sortActions } from "./sorting";
import { useFolderMenu } from "./menu";
import type { ShellArtifact, ShellFolderEntry } from "../canvas/content";
import type { FolderMemo } from "./entries";

export function useFolderState(options: FolderProps) {
  const pathState = useFolderPath(options);
  const userState = useFolderSelection();
  useRememberFolder(pathState, options);
  const files = folderContents(options, pathState);
  const visible = visibleEntries(pathState, files, userState);
  const move = changeFolder(userState, files, pathState, options);
  const routing = folderNavigation(pathState, move, files, options);
  const actions = folderChanges(files, options, pathState, move, userState);
  const renameActions = useRenameEntry(userState, pathState, files, move, options, actions);
  const duplicateActions = duplicateEntry(actions, options, userState);
  const trashActions = removeEntries(actions, visible, userState);
  const newActions = addFolder(actions, pathState, userState);
  const selection = selectFiles(actions, move, userState, visible);
  const movement = moveSelection(visible, userState, selection, pathState);
  useFolderFocus(userState, visible, pathState);
  const sorting = sortActions(options, pathState);
  const headings = columnHeadings(pathState, options, visible);
  const context = useFolderMenu(sorting);
  return {
    userState,
    visible,
    context,
    pathState,
    duplicateActions,
    trashActions,
    selection,
    newActions,
    move,
    routing,
    movement,
    actions,
    headings,
    sorting,
    files,
    renameActions,
    options,
  };
}

export type FolderState = ReturnType<typeof useFolderState>;

export type FolderProps = {
  name: string;
  entries: ShellFolderEntry[];
  lookup: (name: string) => ShellArtifact | undefined;
  width: number;
  memo?: FolderMemo;
  onMemo: (memo: FolderMemo) => void;
  onOpen: (name: string) => void;
  onSeed: (name: string, artifact: ShellArtifact) => void;
  /** The folder's entries after a rename, a duplicate, a new folder or a move to the trash */
  onChange: (files: ShellFolderEntry[]) => void;
};
