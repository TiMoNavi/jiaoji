"use client";

import type { ShellState } from "../state";
import { Icon } from "../common/icons";
import { SidebarLeftIcon, SidebarRightIcon } from "@hugeicons/core-free-icons";
import { renderWorkspaceMenu } from "../menus/account";
import type { CSSProperties } from "react";
import { WorkAreaContext } from "../canvas/state";
import { css } from "../styles/shell";
import { renderSearch } from "../menus/search";
import { renderSidebarContainer } from "../navigation/sidebar";
import { renderMain } from "./columns";
import { renderCanvas } from "../canvas/panel";

function renderOpenButtons(shell: ShellState) {
  const { sideHidden, overlay } = shell.sidebar;
  const { narrow, setDrawer } = shell.drawerState;
  const { setCollapsed } = shell.sizes;
  const { ws, paneOpen } = shell.canvas;
  const { panelTitle } = shell.options;
  const { openPane } = shell.panelActions;
  return (
    <>
      {" "}
      <button
        className="ui-as-icon-btn ui-as-side-open"
        type="button"
        aria-label="Open sidebar"
        tabIndex={sideHidden ? 0 : -1}
        inert={!!overlay}
        onClick={() => (narrow ? setDrawer(true) : setCollapsed(false))}
      >
        <Icon icon={SidebarLeftIcon} size={16} />
        <span className="ui-as-open-label">对话 · 设置</span>
      </button>
      {/* The same for the work area on the right: its icon waits in the top right corner while it's closed */}
      {ws && (
        <button
          className="ui-as-icon-btn ui-as-panel-open"
          type="button"
          aria-label={`Open ${panelTitle.toLowerCase()}`}
          tabIndex={paneOpen ? -1 : 0}
          inert={!!overlay}
          onClick={openPane}
        >
          <Icon icon={SidebarRightIcon} size={16} />
          <span className="ui-as-open-label">{panelTitle}</span>
        </button>
      )}
    </>
  );
}

function renderScrim(shell: ShellState) {
  const { setDrawer, narrow } = shell.drawerState;
  const { setPaneOpen } = shell.canvas;
  return (
    <div
      className="ui-as-scrim"
      aria-hidden="true"
      onClick={() => {
        setDrawer(false);
        if (narrow) setPaneOpen(false);
      }}
    />
  );
}

function renderHeader(shell: ShellState) {
  const { header } = shell.options;
  const { sideBarRef } = shell.drawerState;
  const { sideHidden, rail, overlay } = shell.sidebar;
  const { setCollapsed } = shell.sizes;
  const workspaceMenu = renderWorkspaceMenu(shell);
  return (
    <>
      {" "}
      {header && (
        <>
          <div ref={sideBarRef} className="ui-as-bar ui-as-bar--side" inert={sideHidden}>
            {workspaceMenu}
            <button
              className="ui-as-icon-btn"
              type="button"
              aria-label={rail ? "Expand sidebar" : "Collapse sidebar"}
              title={rail ? "Expand sidebar" : undefined}
              onClick={() => setCollapsed((c) => !c)}
            >
              <Icon icon={SidebarLeftIcon} size={16} />
            </button>
          </div>
          <div className="ui-as-bar ui-as-bar--main" inert={!!overlay}>
            <div className="ui-as-bar__title">{header.title}</div>
            {header.actions && <div className="ui-as-bar__actions">{header.actions}</div>}
          </div>
        </>
      )}
    </>
  );
}

function frameAttributes(shell: ShellState) {
  const { root, narrow, drawer, resizing } = shell.drawerState;
  const { className, railNav, header, layout } = shell.options;
  const { sideW, paneW } = shell.sizes;
  const { rail } = shell.sidebar;
  const { ws, paneOpen } = shell.canvas;
  return {
    ref: root,
    className: ["ui-as", "ui-as-app", className].filter(Boolean).join(" "),
    style: { "--side-w": sideW + "px", "--panel-w": paneW + "px" } as CSSProperties,
    "data-collapsed": rail || undefined,
    "data-rail": railNav ? "" : undefined,
    "data-drawer": (narrow && drawer) || undefined,
    "data-panel": ws ? (paneOpen ? "open" : "closed") : undefined,
    "data-resizing": resizing || undefined,
    "data-header": header ? "" : undefined,
    "data-layout": layout,
  };
}

export function renderFrame(shell: ShellState) {
  const { ws } = shell.canvas;
  const { search, setSearch } = shell.commands;
  return (
    <WorkAreaContext.Provider value={ws}>
      <div
        {...frameAttributes(shell)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && !search) {
            e.preventDefault();
            e.stopPropagation();
            setSearch(true);
          }
        }}
      >
        <style href="ui-app-shell" precedence="default">
          {css}
        </style>
        {renderSearch(shell)}
        {renderOpenButtons(shell)}
        {renderScrim(shell)}
        {renderHeader(shell)}
        {renderSidebarContainer(shell)}
        {renderMain(shell)}
        {renderCanvas(shell)}
      </div>
    </WorkAreaContext.Provider>
  );
}
