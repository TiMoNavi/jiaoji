"use client";

import { type FolderProps, type FolderState, useFolderState } from "./state";
import { QuickLook } from "./quick-look";
import { isFolder } from "./entries";
import { renderFolderList, showFolderMenu } from "./list";
import { folderMenu } from "./menu";
import { renderFolderLabels, renderFolderSearch, renderFolderToolbar } from "./toolbar";
import { number0 } from "../canvas/content";

function renderFolderPreview(shell: FolderState) {
  const { look, setLook } = shell.userState;
  const { current } = shell.visible;
  const { lookup } = shell.options;
  const { inside } = shell.files;
  const { listRef } = shell.pathState;
  return (
    <>
      {" "}
      {look && current && (
        <QuickLook
          entry={current}
          artifact={isFolder(current) ? undefined : lookup(current.name)}
          inside={isFolder(current) ? inside(current) : undefined}
          onClose={() => {
            setLook(false);
            listRef.current?.focus();
          }}
        />
      )}
    </>
  );
}

function renderFolderBody(shell: FolderState) {
  const { setSel, setCur } = shell.userState;
  const { ctx } = shell.context;
  const { count, crumbs } = shell.headings;
  const { q } = shell.pathState;

  return (
    <div
      className="ui-asw-fd__body"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          setSel([]);
          setCur(null);
        }
      }}
      onContextMenu={(e) => showFolderMenu(shell, e)}
    >
      {renderFolderList(shell)}
      {ctx.render((kind) => folderMenu(shell, kind))}
      {count === 0 && (
        <p className="ui-asw-fd__empty">
          {q ? `Nothing in ${crumbs[crumbs.length - 1]} matches “${q}”` : "This folder is empty"}
        </p>
      )}
      {renderFolderPreview(shell)}
    </div>
  );
}

function renderFolderView(shell: FolderState) {
  const { count } = shell.headings;
  const { sel, said } = shell.userState;

  return (
    <div className="ui-asw-fd">
      {renderFolderToolbar(shell)}
      {renderFolderSearch(shell)}
      {renderFolderLabels(shell)}
      {renderFolderBody(shell)}
      <p className="ui-asw-fd__foot ui-asw-num">
        {count === 1 ? "1 item" : `${number0.format(count)} items`}
        {sel.length > 0 && `, ${number0.format(sel.length)} selected`}
      </p>
      <span className="ui-asw-sr" role="status" aria-live="polite">
        {said}
      </span>
    </div>
  );
}

export function FolderView(props: FolderProps) {
  return renderFolderView(useFolderState(props));
}
