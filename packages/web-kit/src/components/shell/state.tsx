"use client";

import type { AppShellProps } from "./contracts";
import { useColumnSizes } from "./layout/use-widths";
import { usePanelActions, useShellPanel } from "./canvas/use-shell-panel";
import { useColumnObserver, useDrawer, useSidebarNavigation } from "./layout/use-drawer";
import { useOverlayFocus, useShellEscape } from "./layout/use-focus";
import { useShellSearch } from "./menus/use-search";
import { useGuide, useGuideHeight, useGuideProgress } from "./navigation/use-guide";
import { useShellAccount } from "./menus/use-account";
import { defaultNav, defaultProjects, defaultSetup } from "./navigation/types";

export function useShellState(props: AppShellProps) {
  const options = shellOptions(props);
  const sizes = useColumnSizes(options);
  const canvas = useShellPanel(options);
  const drawerState = useDrawer();
  useColumnObserver(drawerState, sizes, canvas, options);
  const sidebar = useSidebarNavigation(sizes, drawerState, options, canvas);
  useOverlayFocus(sidebar, drawerState);
  const panelActions = usePanelActions(canvas, drawerState);
  const commands = useShellSearch(options);
  const guideState = useGuide();
  const guideSize = useGuideHeight(guideState);
  useShellEscape(guideState, drawerState, canvas);
  const progress = useGuideProgress(options);
  const identity = useShellAccount(options);
  return {
    options,
    sidebar,
    identity,
    commands,
    drawerState,
    sizes,
    progress,
    guideSize,
    guideState,
    canvas,
    panelActions,
  };
}

export type ShellState = ReturnType<typeof useShellState>;

export function shellOptions(props: AppShellProps) {
  const {
    workspace: workspaceName = "交集",
    workspaceMeta = "",
    user = { name: "" },
    nav = defaultNav,
    projects = defaultProjects,
    setup = defaultSetup,
    panelTitle = "Workspace",
    defaultPanelOpen = true,
    defaultCollapsed = false,
    sideCards = true,
    rail: railNav,
  } = props;
  return {
    ...props,
    workspaceName,
    workspaceMeta,
    user,
    nav,
    projects,
    setup,
    panelTitle,
    defaultPanelOpen,
    defaultCollapsed,
    sideCards,
    railNav,
  };
}
