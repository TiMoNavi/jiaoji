"use client";

import type { ShellState } from "../state";
import type { MenuItem } from "../menus/items";
import {
  ArrowDown01Icon,
  FolderAddIcon,
  FolderOpenIcon,
  GridViewIcon,
  Search01Icon,
  SidebarLeftIcon,
} from "@hugeicons/core-free-icons";
import { Dropdown } from "../menus/dropdown";
import { Icon } from "../common/icons";
import type { ShellNavItem } from "./types";
import { renderAccountMenu } from "../menus/account";
import { firstChar } from "../layout/limits";

function projectActions(shell: ShellState) {
  const { project, setProject, go } = shell.sidebar;
  const { projects } = shell.options;
  const projectItems: MenuItem[] = [
    {
      label: "All projects",
      icon: GridViewIcon,
      checked: !project,
      onSelect: () => setProject(null),
    },
    ...projects.map((name, i) => ({
      label: name,
      icon: FolderOpenIcon,
      checked: project === name,
      divider: i === 0,
      onSelect: () => setProject(name),
    })),
    { label: "New project", icon: FolderAddIcon, divider: true, onSelect: () => go("New project") },
  ];
  return projectItems;
}

function renderProjectSwitcher(shell: ShellState) {
  const { project } = shell.sidebar;
  const projectItems = projectActions(shell);
  return (
    <Dropdown
      className="ui-as-project-menu"
      title="Projects"
      items={projectItems}
      trigger={({ open, toggle }) => (
        <button
          className="ui-as-side__workspace"
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={toggle}
        >
          <span className="ui-as-side__name" title={project ?? "All projects"}>
            {project ?? "All projects"}
          </span>
          <Icon icon={ArrowDown01Icon} size={13} />
        </button>
      )}
    />
  );
}

export function renderRailHead(shell: ShellState) {
  const { railNav } = shell.options;
  const { searchBtn, search, setSearch } = shell.commands;
  const { narrow, setDrawer } = shell.drawerState;
  const railHead = railNav && (
    <header className="ui-as-side__head">
      {renderProjectSwitcher(shell)}
      <span className="ui-as-side__tools">
        <button
          ref={searchBtn}
          className="ui-as-icon-btn"
          type="button"
          aria-label="Search"
          aria-keyshortcuts="Meta+K"
          aria-haspopup="dialog"
          aria-expanded={search}
          title="Search ⌘K"
          onClick={() => setSearch(true)}
        >
          <Icon icon={Search01Icon} size={16} />
        </button>
        {narrow && (
          <button
            className="ui-as-icon-btn"
            type="button"
            aria-label="Close sidebar"
            onClick={() => setDrawer(false)}
          >
            <Icon icon={SidebarLeftIcon} size={16} />
          </button>
        )}
      </span>
    </header>
  );
  return railHead;
}

function renderRailItem(shell: ShellState, item: ShellNavItem, i: number) {
  const { railNav } = shell.options;
  const { go } = shell.sidebar;
  return (
    <button
      key={`${i}-${item.label}`}
      type="button"
      className="ui-as-rail__item"
      aria-label={item.label}
      title={item.label}
      aria-current={railNav?.active === item.label ? "page" : undefined}
      onClick={() => go(item.label)}
    >
      <Icon icon={item.icon} size={18} />
      {!!item.count && item.count > 0 && <span className="ui-as-rail__dot" aria-hidden="true" />}
    </button>
  );
}

export function renderRailColumn(shell: ShellState) {
  const { workspaceActions, railNav } = shell.options;
  const { workspace } = shell.identity;
  const railItem = (item: ShellNavItem, i: number) => renderRailItem(shell, item, i);
  const workspaceItems = workspaceActions ?? [];
  const accountMenu = renderAccountMenu(shell);
  const railColumn = railNav && (
    <nav className="ui-as-rail" aria-label="Apps">
      <Dropdown
        className="ui-as-rail__ws"
        items={workspaceItems}
        trigger={({ open, toggle }) => (
          <button
            className="ui-as-rail__logo"
            type="button"
            aria-haspopup="menu"
            aria-expanded={open}
            aria-label={workspace}
            title={workspace}
            onClick={toggle}
          >
            {firstChar(workspace).toUpperCase()}
          </button>
        )}
      />
      <span className="ui-as-rail__line" aria-hidden="true" />
      {railNav.items.map(railItem)}
      <span className="ui-as-rail__spacer" />
      {railNav.bottom?.map(railItem)}
      {accountMenu}
    </nav>
  );
  return railColumn;
}
