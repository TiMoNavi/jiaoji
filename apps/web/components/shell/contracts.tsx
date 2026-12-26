"use client";

import type { ReactNode } from "react";
import type { ShellGroup, ShellNavItem } from "./navigation/types";
import type { SetupGroup } from "@/components/aui/setup-guide-clean";
import type { WorkArea, WorkAreaOptions } from "./canvas/types";
import type { MenuItem } from "./menus/items";

/** A chat in the sidebar – `folder` puts it inside one of the projects, which then open and close like folders */
export type ShellChat = {
  id: string;
  title: string;
  pinned?: boolean;
  unread?: boolean;
  folder?: string;
};

export type AppShellProps = {
  children: ReactNode;
  /** Label of the menu item or project that is open */
  active?: string;
  /** Called with the label of a menu item or project when it is clicked */
  onNavigate?: (label: string) => void;
  workspace?: string;
  /** Line under the workspace's name in its menu */
  workspaceMeta?: string;
  /** The account at the bottom – its menu shows the email under the name (made up from the name when left out) */
  user?: { name: string; avatar?: string; email?: string };
  nav?: ShellNavItem[];
  projects?: string[];
  /** Lists under the menu instead of Projects, e.g. Tools or Pipelines */
  groups?: ShellGroup[];
  /**
   * Chats in the sidebar: the projects turn into folders that open and close and hold their chats; the other chats
   * follow under Pinned and Chats. Pin, rename, mark as unread, move, copy or archive them from their ⋯ menu,
   * and drag them into another order or into a folder
   */
  chats?: ShellChat[];
  /** While the chats load: gray rows in their place (folders, chats, labels); the menu above them stays real */
  chatsLoading?: boolean;
  /** Called when a chat is clicked (default: onNavigate with its title) */
  onOpenChat?: (chat: ShellChat) => void;
  /** Tasks behind "Getting started" */
  setup?: SetupGroup[];
  /** Sidebar width in px – drag its edge between min and max; double-click the edge for the default again */
  sidebarWidth?: { default?: number; min?: number; max?: number };
  /**
   * The work area on the right of the main area, with tabs like Codex: the screen's own tabs, artifacts in the shared
   * viewers and New tabs with the start options – resizable and collapsible. Pass the options, or the result of
   * useWorkArea when the page opens artifacts itself
   */
  workArea?: WorkArea | WorkAreaOptions;
  /** Plain content for the work area – shown as its one tab, named by panelTitle (use `workspace` for more) */
  panel?: ReactNode;
  /**
   * A header across the whole app, like Claude's: the workspace and the sidebar toggle over the sidebar, the page's title and
   * actions over the page, and the work area's title over the work area – one bar, one line under it
   */
  header?: { title: ReactNode; actions?: ReactNode } | false;
  /** The cards at the bottom of the sidebar – what's new and Getting started (default: shown) */
  sideCards?: boolean;
  /* 交集加的：侧栏底部的自定义内容，以及两个菜单里的项目 */
  sideExtra?: ReactNode;
  workspaceActions?: MenuItem[];
  accountActions?: MenuItem[];
  /** Heading of the right work area */
  panelTitle?: string;
  /** What the tab of a plain `panel` shows instead of panelTitle, e.g. "Brief / Summer launch" */
  panelHeading?: ReactNode;
  /**
   * Turns the sidebar into a settings sidebar: a back link with this title ("‹ Settings") in place of the workspace,
   * and no news or setup cards at the bottom. Clicking it calls onNavigate with `label` (default "Back to app").
   */
  back?: { title: string; label?: string };
  /** Start with the work area folded away – its icon waits in the top right corner (default: open) */
  defaultPanelOpen?: boolean;
  /** Starts with the sidebar folded to its icons (desktop) – for screens that want the room, e.g. a chat with charts */
  defaultCollapsed?: boolean;
  /** Width of the right work area in px, like sidebarWidth – on screens wider than 1440px the default and max grow in proportion */
  panelWidth?: { default?: number; min?: number; max?: number };
  /** "inset": the page as a rounded panel on the gray page; "flat": edge to edge, split by a hairline. Without it,
   *  data-shell="flat" on an ancestor makes it flat */
  layout?: "inset" | "flat";
  /**
   * A double sidebar, like Codex and ChatGPT: a column of icons on the gray page that always stays (the workspace on
   * top, these items, the account at the bottom), and the chats inside the main area – in a light gray column of their
   * own, split from the page by a line; it stays open and can be dragged wider or narrower. With it, the column's head
   * is a project switcher – "All projects" or one of `projects`, which narrows the chats to that project
   */
  rail?: {
    items: ShellNavItem[];
    /** Items at the bottom, above the account */ bottom?: ShellNavItem[];
    /** The rail item that is open */ active?: string;
  };
  className?: string;
};
