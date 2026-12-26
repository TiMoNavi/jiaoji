"use client";

import { type HistoryProps, type HistoryState, useHistoryState } from "./state";
import { chatItems } from "./chat-menu";
import { folderItems } from "./folder-menu";
import { createPortal } from "react-dom";
import { MenuList } from "../menus/items";
import { refocus } from "../menus/focus";
import type { ShellChat } from "../contracts";
import { renderChat } from "./row";
import { renderHistoryFolder } from "./folder";

function renderActions(shell: HistoryState) {
  const { menu, setMenu } = shell.items;
  const { open, openFolder } = shell.sections;
  const { side } = shell.options;
  const { panel } = shell.notices;
  const { menuButton } = shell.location;

  if (!menu || (!open && !openFolder) || !side.current) return null;
  const items = open
    ? chatItems(shell, open)
    : openFolder
      ? folderItems(shell, openFolder.name, openFolder.pinned)
      : [];
  return createPortal(
    <div
      ref={panel}
      className="ui-as-menu ui-as-chat-menu"
      style={{ left: menu.left }}
      role="dialog"
      aria-label={`Options for ${open ? open.title : openFolder?.name}`}
      onKeyDown={(e) => {
        // Tab leaves the menu from its ⋯ button, so the focus goes on to the row's next control
        if (e.key !== "Tab") return;
        menuButton(menu.id)?.focus({ preventScroll: true });
        setMenu(null);
      }}
    >
      <MenuList
        items={items}
        onPick={() => {
          const button = menuButton(menu.id);
          setMenu(null);
          refocus(button);
        }}
      />
    </div>,
    side.current,
  );
}

function renderHistoryRows(shell: HistoryState) {
  const { pinnedFolders, pinnedChats, otherFolders, loose } = shell.sections;
  const { showLoose, app } = shell.options;
  const { toast } = shell.notices;

  const row = (chat: ShellChat) => renderChat(shell, chat);
  const folderRow = (folder: { name: string; pinned: boolean }) =>
    renderHistoryFolder(shell, folder);
  return (
    <>
      {/* Pinned folders and chats on top, then the other folders with their chats indented inside, then the loose chats */}
      {(pinnedFolders.length > 0 || pinnedChats.length > 0) && (
        <div className="ui-as-side__group ui-as-chat-pinned" role="group" aria-label="Pinned">
          <span className="ui-as-side__label">置顶</span>
          {pinnedFolders.map(folderRow)}
          {pinnedChats.map((c) => row(c))}
        </div>
      )}
      <div className="ui-as-side__group ui-as-chat-folders" role="group" aria-label="Projects">
        <span className="ui-as-side__label">Projects</span>
        {otherFolders.length === 0 && <span className="ui-as-side__empty">No projects yet</span>}
        {otherFolders.map(folderRow)}
      </div>
      {showLoose && (
        <div className="ui-as-side__group ui-as-chats" role="group" aria-label="Chats">
          <span className="ui-as-side__label">对话</span>
          {loose.length === 0 && <span className="ui-as-side__empty">No chats yet</span>}
          {loose.map((c) => row(c))}
        </div>
      )}
      {renderActions(shell)}
      {toast && app.current && createPortal(toast, app.current)}
    </>
  );
}

export function ChatList(props: HistoryProps) {
  return renderHistoryRows(useHistoryState(props));
}
