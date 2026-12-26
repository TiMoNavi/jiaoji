"use client";

import { useDocumentContent, useDocumentRefs, useTrackSelection } from "./model-state";
import {
  checklistCommands,
  codeCommands,
  documentFocus,
  editCommands,
  listCommands,
} from "./commands";
import { editLinks } from "./link";
import { markdownCommands, textCommands, useDocContext } from "./input";
import { documentLayout } from "./formats";
import type { ShellArtifact } from "../canvas/content";

export function useDocumentEditorState(options: DocumentProps) {
  const refs = useDocumentRefs(options);
  const content = useDocumentContent(refs, options);
  useTrackSelection(refs, content);
  const focus = documentFocus(refs);
  const commands = editCommands(refs, content, focus);
  const lists = listCommands(focus, content, commands);
  const codeStyle = codeCommands(focus, content, commands);
  const marks = checklistCommands(focus, refs, commands);
  const links = editLinks(focus, content, refs, commands);
  const markdownEntry = markdownCommands(refs, content, lists);
  const context = useDocContext(refs);
  const text = textCommands(focus, commands, refs, lists);
  const layout = documentLayout(options, refs);
  return {
    context,
    refs,
    commands,
    links,
    codeStyle,
    lists,
    content,
    marks,
    text,
    layout,
    focus,
    options,
    markdownEntry,
  };
}

export type DocumentEditorState = ReturnType<typeof useDocumentEditorState>;

export type DocumentProps = {
  name: string;
  doc: NonNullable<ShellArtifact["doc"]>;
  edited: boolean;
  width: number;
  onChange: (html: string) => void;
};
