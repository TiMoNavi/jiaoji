"use client";

import { type DocumentEditorState, type DocumentProps, useDocumentEditorState } from "./state";
import { docKey, onDocInput, onDocPointer } from "./input";
import { number0 } from "../canvas/content";
import { renderDocToolbar } from "./formats";
import { docMenu } from "./context-actions";

function renderContent(shell: DocumentEditorState) {
  const { ed } = shell.refs;
  const { name } = shell.options;
  const { wordAt, ctx } = shell.context;
  return (
    <div
      ref={ed}
      className="ui-asw-doc"
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      aria-label={`${name}, document`}
      spellCheck
      onFocus={() => document.execCommand("defaultParagraphSeparator", false, "p")}
      onKeyDown={(e) => docKey(shell, e)}
      onInput={(e) => onDocInput(shell, e)}
      onPaste={(e) => {
        e.preventDefault();
        document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        wordAt(e.clientX, e.clientY);
        ctx.open(e.clientX, e.clientY, "doc", ed.current);
      }}
      onPointerDown={(e) => onDocPointer(shell, e)}
    />
  );
}

function renderDocumentEditor(shell: DocumentEditorState) {
  const { ctx } = shell.context;
  const { count, said } = shell.refs;
  const { edited } = shell.options;

  const plural = (n: number, one: string) => `${number0.format(n)} ${one}${n === 1 ? "" : "s"}`;

  return (
    <div className="ui-asw-dc">
      {renderDocToolbar(shell)}
      {renderContent(shell)}
      {ctx.render(() => ({ label: "Edit", items: docMenu(shell) }))}
      <p className="ui-asw-dc__foot ui-asw-num">
        {plural(count.words, "word")}
        <i aria-hidden="true"> · </i>
        {plural(count.chars, "character")}
        {edited && (
          <>
            <i aria-hidden="true"> · </i>Edited
          </>
        )}
      </p>
      <span className="ui-asw-sr" role="status" aria-live="polite">
        {said}
      </span>
    </div>
  );
}

export function DocEditor(props: DocumentProps) {
  return renderDocumentEditor(useDocumentEditorState(props));
}
