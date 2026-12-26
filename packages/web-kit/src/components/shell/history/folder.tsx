"use client";

import type { HistoryState } from "./state";
import { Icon } from "../common/icons";
import {
  ArrowRight01Icon,
  Folder01Icon,
  FolderOpenIcon,
  MoreHorizontalIcon,
  PinIcon,
  PinOffIcon,
} from "@hugeicons/core-free-icons";
import { Fragment, type DragEvent as ReactDragEvent } from "react";
import { renderChat } from "./row";

function renderFolderInput(shell: HistoryState, name: string) {
  const { renameFolder } = shell.folderActions;
  return (
    <input
      className="ui-as-chat-row__rename ui-as-chat-folder__rename"
      defaultValue={name}
      aria-label="Project name"
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      onBlur={(e) => renameFolder(name, e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          e.currentTarget.value = name;
          e.currentTarget.blur();
        }
      }}
    />
  );
}

function renderFolderLink(shell: HistoryState, name: string, isOpen: boolean) {
  const { rail } = shell.options;
  const { dropFolder, toggleFolder } = shell.projectsState;
  return (
    <button
      type="button"
      className="ui-as-side__item ui-as-chat-folder"
      aria-expanded={isOpen}
      title={rail ? name : undefined}
      data-drop={dropFolder === name || undefined}
      onClick={() => toggleFolder(name)}
    >
      <Icon icon={isOpen ? FolderOpenIcon : Folder01Icon} size={16} />
      <span className="ui-as-side__text" title={name}>
        {name}
      </span>
      {/* On hover a small arrow right after the name: right when closed, down when open */}
      <span className="ui-as-chat-folder__arrow" aria-hidden="true">
        <Icon icon={ArrowRight01Icon} size={13} />
      </span>
    </button>
  );
}

function renderFolderTools(shell: HistoryState, name: string, pinned: boolean) {
  const { menu } = shell.items;
  const { openMenu } = shell.location;
  const { togglePinFolder } = shell.folderActions;
  return (
    <span className="ui-as-chat-row__tools">
      <button
        type="button"
        className="ui-as-chat-row__tool"
        aria-label={`Options for ${name}`}
        aria-haspopup="menu"
        aria-expanded={menu?.id === `folder:${name}`}
        data-chat-menu={`folder:${name}`}
        onClick={(e) => openMenu(`folder:${name}`, e.currentTarget)}
      >
        <Icon icon={MoreHorizontalIcon} size={15} />
      </button>
      <button
        type="button"
        className="ui-as-chat-row__tool ui-as-chat-row__pin"
        aria-label={pinned ? `Unpin ${name}` : `Pin ${name}`}
        aria-pressed={pinned}
        tabIndex={-1}
        onClick={() => togglePinFolder(name)}
      >
        <Icon icon={pinned ? PinOffIcon : PinIcon} size={14} />
      </button>
    </span>
  );
}

function dragOverFolder(shell: HistoryState, name: string, e: ReactDragEvent<HTMLDivElement>) {
  const { drag, setOver, over } = shell.pointer;
  const { setDropFolder } = shell.projectsState;
  if (!drag) return;
  e.preventDefault();
  if (drag.kind === "chat") {
    setDropFolder(name);
    setOver(null);
    return;
  }
  const r = e.currentTarget.getBoundingClientRect();
  const after = e.clientY > r.top + r.height / 2;
  if (over?.id !== `folder:${name}` || over.after !== after)
    setOver({ id: `folder:${name}`, after });
}

function renderFolderHeader(shell: HistoryState, name: string, pinned: boolean, isOpen: boolean) {
  const { over, drag, setDragState } = shell.pointer;
  const { renamingFolder, setDropFolder } = shell.projectsState;
  const { menu } = shell.items;
  const { lift, endDrag } = shell.dragging;
  const { dropInto } = shell.moving;
  const { moveFolder } = shell.folderDrop;

  const overMe = over?.id === `folder:${name}` && drag?.kind === "folder" && drag.id !== name;
  return (
    <div
      className="ui-as-chat-folder-row"
      draggable={renamingFolder !== name}
      data-menu={menu?.id === `folder:${name}` || undefined}
      data-dragging={(drag?.kind === "folder" && drag.id === name) || undefined}
      data-drop={overMe ? (over.after ? "after" : "before") : undefined}
      onDragStart={(e) => lift(e, name, () => setDragState({ kind: "folder", id: name }))}
      onDragOver={(e) => dragOverFolder(shell, name, e)}
      onDragLeave={() => setDropFolder((f) => (f === name ? null : f))}
      onDrop={(e) => {
        e.preventDefault();
        if (drag?.kind === "chat") dropInto(name);
        else if (drag?.kind === "folder" && over) moveFolder(drag.id, name, over.after);
        endDrag();
      }}
      onDragEnd={endDrag}
    >
      {renamingFolder === name
        ? renderFolderInput(shell, name)
        : renderFolderLink(shell, name, isOpen)}
      {renderFolderTools(shell, name, pinned)}
    </div>
  );
}

export function renderHistoryFolder(
  shell: HistoryState,
  { name, pinned }: { name: string; pinned: boolean },
) {
  const { list } = shell.items;
  const { openFolders } = shell.projectsState;

  const inside = list.filter((c) => !c.pinned && c.folder === name);
  const isOpen = openFolders.has(name);
  return (
    <Fragment key={name}>
      {renderFolderHeader(shell, name, pinned, isOpen)}
      {isOpen && (
        <div className="ui-as-chat-folder__chats">
          {inside.length === 0 ? (
            <span className="ui-as-side__empty ui-as-chat-folder__empty">No chats yet</span>
          ) : (
            inside.map((c) => renderChat(shell, c, true))
          )}
        </div>
      )}
    </Fragment>
  );
}
