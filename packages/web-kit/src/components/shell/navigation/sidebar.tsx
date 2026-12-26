"use client";

import type { ShellState } from "../state";
import { renderAccountMenu, renderWorkspaceMenu } from "../menus/account";
import { Icon } from "../common/icons";
import { FolderOpenIcon, Search01Icon, SidebarLeftIcon } from "@hugeicons/core-free-icons";
import { shortCount } from "../layout/limits";
import { ChatsSkeleton } from "../history/loading";
import { ChatList } from "../history/list";
import { renderRailColumn, renderRailHead } from "./rail";
import { renderGroup } from "./items";
import { renderSetup } from "./setup";

function renderSidebarHead(shell: ShellState) {
  const { narrow, setDrawer } = shell.drawerState;
  const { rail } = shell.sidebar;
  const { setCollapsed } = shell.sizes;

  const workspaceMenu = renderWorkspaceMenu(shell);
  return (
    <>
      <header className="ui-as-side__head">
        {workspaceMenu}
        <span className="ui-as-side__tools">
          <button
            className="ui-as-icon-btn"
            type="button"
            aria-label={narrow ? "Close sidebar" : rail ? "Expand sidebar" : "Collapse sidebar"}
            title={rail ? "Expand sidebar" : undefined}
            onClick={() => (narrow ? setDrawer(false) : setCollapsed((c) => !c))}
          >
            <Icon icon={SidebarLeftIcon} size={16} />
          </button>
        </span>
      </header>

      {renderSideSearch(shell)}
    </>
  );
}

function renderSideSearch(shell: ShellState) {
  const { searchBtn, search, setSearch } = shell.commands;
  const { rail } = shell.sidebar;
  return (
    <button
      ref={searchBtn}
      className="ui-as-side__search"
      type="button"
      title={rail ? "Search ⌘K" : undefined}
      aria-keyshortcuts="Meta+K"
      aria-haspopup="dialog"
      aria-expanded={search}
      onClick={() => setSearch(true)}
    >
      <Icon icon={Search01Icon} size={15} />
      <span>搜索…</span>
      <kbd>⌘K</kbd>
    </button>
  );
}

function renderNavigation(shell: ShellState) {
  const { nav, active } = shell.options;
  const { rail, go } = shell.sidebar;
  return (
    <div className="ui-as-side__group">
      {nav.map((item, i) => (
        <button
          key={`${i}-${item.label}`}
          type="button"
          className="ui-as-side__item"
          aria-current={active === item.label ? "page" : undefined}
          title={rail ? item.label : undefined}
          onClick={() => go(item.label)}
        >
          <Icon icon={item.icon} size={16} />
          <span className="ui-as-side__text" title={item.label}>
            {item.label}
          </span>
          {!!item.count && item.count > 0 && (
            <span className="ui-as-side__count" title={item.count.toLocaleString()}>
              {shortCount(item.count)}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

function renderProjects(shell: ShellState) {
  const { projects, active } = shell.options;
  const { rail, go } = shell.sidebar;
  return (
    <>
      <span className="ui-as-side__label">Projects</span>
      {projects.length === 0 && <span className="ui-as-side__empty">No projects yet</span>}
      {projects.map((name, i) => (
        <button
          key={`${i}-${name}`}
          type="button"
          className="ui-as-side__item"
          aria-current={active === name ? "page" : undefined}
          title={rail ? name : undefined}
          onClick={() => go(name)}
        >
          <Icon icon={FolderOpenIcon} size={16} />
          <span className="ui-as-side__text" title={name}>
            {name}
          </span>
        </button>
      ))}
    </>
  );
}

function renderHistory(shell: ShellState) {
  const { chats, chatsLoading, projects, active, onOpenChat } = shell.options;
  const { project, rail, go } = shell.sidebar;
  const { sideRef, root } = shell.drawerState;
  return (
    <>
      {" "}
      {chats && chatsLoading ? (
        <ChatsSkeleton />
      ) : (
        chats && (
          <ChatList
            key={project ?? "all"}
            chats={project ? chats.filter((c) => c.folder === project) : chats}
            projects={project ? [project] : projects}
            loose={!project}
            rail={rail}
            active={active}
            side={sideRef}
            app={root}
            onOpen={(chat) => (onOpenChat ? onOpenChat(chat) : go(chat.title))}
            onOpenFolder={go}
          />
        )
      )}
    </>
  );
}

function renderSidebar(shell: ShellState) {
  const { railNav, groups, chats, sideExtra } = shell.options;
  return (
    <>
      {railNav ? renderRailHead(shell) : renderSidebarHead(shell)}
      <nav className="ui-as-side__nav" aria-label="Main menu">
        {renderNavigation(shell)}
        {groups
          ? groups.map((group, gi) => renderGroup(shell, group, gi))
          : chats
            ? null
            : renderProjects(shell)}
        {renderHistory(shell)}
      </nav>
      <div className="ui-as-side__foot">
        {renderSetup(shell)}
        {sideExtra}
        {!railNav && renderAccountMenu(shell)}
      </div>
    </>
  );
}

export function renderSidebarContainer(shell: ShellState) {
  const { sideRef, sideBarRef } = shell.drawerState;
  const { sideHidden, overlay } = shell.sidebar;
  const { railNav } = shell.options;
  const sideContent = renderSidebar(shell);
  const railColumn = renderRailColumn(shell);
  return (
    <aside
      ref={sideRef}
      className="ui-as-side"
      inert={sideHidden || overlay === "panel"}
      onPointerEnter={() => sideBarRef.current?.setAttribute("data-hot", "")}
      onPointerLeave={() => sideBarRef.current?.removeAttribute("data-hot")}
    >
      {railNav ? (
        <>
          {railColumn}
          <div className="ui-as-side__col">{sideContent}</div>
        </>
      ) : (
        sideContent
      )}
    </aside>
  );
}
