"use client";

import type { HistoryState } from "./state";
import type { ShellChat } from "../contracts";
import { Icon } from "../common/icons";
import { MoreHorizontalIcon, PinIcon, PinOffIcon } from "@hugeicons/core-free-icons";
import type { DragEvent as ReactDragEvent } from "react";

function renderChatInput(shell: HistoryState, chat: ShellChat) {
  const { update } = shell.actions;
  const { setRenaming } = shell.items;
  return (
    <input
      className="ui-as-chat-row__rename"
      defaultValue={chat.title}
      aria-label="Chat name"
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      onBlur={(e) => {
        const title = e.currentTarget.value.trim();
        if (title) update(chat.id, { title });
        setRenaming(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          e.currentTarget.value = chat.title;
          e.currentTarget.blur();
        }
      }}
    />
  );
}

function renderChatLink(shell: HistoryState, chat: ShellChat) {
  const { active, onOpen } = shell.options;
  const { update } = shell.actions;
  return (
    <button
      type="button"
      className="ui-as-side__item ui-as-chat-row__link"
      aria-current={active === chat.title ? "page" : undefined}
      onClick={() => {
        if (chat.unread) update(chat.id, { unread: false });
        onOpen(chat);
      }}
    >
      <span className="ui-as-side__text" title={chat.title} dir="auto">
        {chat.title}
      </span>
      {chat.unread && <span className="ui-as-chat-row__dot" aria-label="Unread" />}
    </button>
  );
}

function renderChatTools(shell: HistoryState, chat: ShellChat) {
  const { menu } = shell.items;
  const { openMenu } = shell.location;
  const { togglePin } = shell.actions;
  return (
    <span className="ui-as-chat-row__tools">
      <button
        type="button"
        className="ui-as-chat-row__tool"
        aria-label={`Options for ${chat.title}`}
        aria-haspopup="menu"
        aria-expanded={menu?.id === chat.id}
        data-chat-menu={chat.id}
        onClick={(e) => openMenu(chat.id, e.currentTarget)}
      >
        <Icon icon={MoreHorizontalIcon} size={15} />
      </button>
      <button
        type="button"
        className="ui-as-chat-row__tool ui-as-chat-row__pin"
        aria-label={chat.pinned ? `Unpin ${chat.title}` : `Pin ${chat.title}`}
        aria-pressed={!!chat.pinned}
        // One stop per row for the keyboard: pinning is also in the ⋯ menu and on ⌥⌘P
        tabIndex={-1}
        onClick={() => togglePin(chat)}
      >
        <Icon icon={chat.pinned ? PinOffIcon : PinIcon} size={14} />
      </button>
    </span>
  );
}

function dragOverChat(shell: HistoryState, chat: ShellChat, e: ReactDragEvent<HTMLDivElement>) {
  const { drag, over, setOver } = shell.pointer;
  if (drag?.kind !== "chat") return;
  e.preventDefault();
  const r = e.currentTarget.getBoundingClientRect();
  const after = e.clientY > r.top + r.height / 2;
  if (over?.id !== chat.id || over.after !== after) setOver({ id: chat.id, after });
}

export function renderChat(shell: HistoryState, chat: ShellChat, inFolder = false) {
  const { renaming, menu } = shell.items;
  const { drag, over, setDrag } = shell.pointer;
  const { onKey } = shell.shortcuts;
  const { lift, endDrag } = shell.dragging;
  const { drop } = shell.moving;

  return (
    <div
      key={chat.id}
      className="ui-as-chat-row"
      data-indent={inFolder || undefined}
      draggable={renaming !== chat.id}
      data-dragging={drag?.id === chat.id || undefined}
      data-drop={
        over?.id === chat.id && drag?.kind === "chat" && drag.id !== chat.id
          ? over.after
            ? "after"
            : "before"
          : undefined
      }
      data-menu={menu?.id === chat.id || undefined}
      data-pinned={chat.pinned || undefined}
      onKeyDown={onKey(chat)}
      onDragStart={(e) => lift(e, chat.title, () => setDrag(chat.id))}
      onDragOver={(e) => dragOverChat(shell, chat, e)}
      onDrop={(e) => {
        e.preventDefault();
        if (over) drop(over.id, over.after);
        endDrag();
      }}
      onDragEnd={endDrag}
    >
      {renaming === chat.id ? renderChatInput(shell, chat) : renderChatLink(shell, chat)}
      {renderChatTools(shell, chat)}
    </div>
  );
}
