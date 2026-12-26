"use client";

import type { ReactNode } from "react";
import type { IconSvgElement } from "@hugeicons/react";
import type { ShellArtifact } from "./content";
import type { WorkspacePanelProps } from "./start";

/* ---------- Workspace: the work area's tabs, like Codex – the screen's own tabs, artifacts and New tabs ---------- */

/**
 * A tab in the work area. Either the screen's own content – a task, a brief, a run's details – or an artifact by its
 * file name, shown in the shared viewers (document, sheet, folder, code, image) with its content from `artifacts`
 */
export type WorkAreaTab =
  | {
      id: string;
      /** Its name – the tab shows it, × and screen readers say it */
      title: string;
      /** What the tab shows instead of the plain title (the title still names it) */
      label?: ReactNode;
      icon?: IconSvgElement;
      /** A small number after the name, e.g. what waits on you */
      count?: number;
      content: ReactNode;
      artifact?: undefined;
    }
  | {
      /** Defaults to the file name */
      id?: string;
      /** The file name – its content comes from `artifacts` */
      artifact: string;
      /** Where it's from, the line under its name – e.g. the task or the run */
      from?: string;
    };

export type WorkAreaOptions = {
  /** The screen's own tabs and the artifacts it starts with – in this order */
  tabs?: WorkAreaTab[];
  /**
   * The ids of the tabs that are open when the screen starts – and again when the work area opens after its last tab
   * was closed. "new" adds a New tab. Default: every tab in `tabs`, or one New tab when there are none
   */
  defaultTabs?: string[];
  /** The tabs open when the screen starts, if they differ from defaultTabs – e.g. the task and two artifacts, while only the task comes back */
  initialTabs?: string[];
  /** What each artifact shows when it's opened, by file name */
  artifacts?: Record<string, ShellArtifact>;
  /** Called when an artifact is opened – it opens in its own tab, or its tab comes to the front */
  onOpenArtifact?: (name: string, from?: string) => void;
  /**
   * Called when you change an artifact in its tab – a cell of a sheet, its widths or styles, the text of a document,
   * a folder's files – with the whole artifact as it is now. The workspace keeps the change itself while the screen
   * lives; save it here
   */
  onArtifactChange?: (name: string, artifact: ShellArtifact) => void;
  /**
   * What a New tab (the + at the end of the tabs) shows: the start options – an address field, Tools and Suggested.
   * A suggestion with an `artifact` opens it in that tab. false: no + and no New tabs
   */
  newTab?: Pick<WorkspacePanelProps, "tools" | "sources" | "onOpen"> | false;
  /** While the page's data loads: the artifacts' tabs show a gray name and a gray file in their place – the tabs stay where they are */
  loading?: boolean;
};

/** One open tab */
export type OpenTab = { key: string; page?: string; artifact?: string; from?: string };

export type PageTab = Extract<WorkAreaTab, { content: ReactNode }>;

export type WorkAreaState = {
  uid: string;
  loading: boolean;
  tabs: OpenTab[];
  active: string | null;
  /** Counts up whenever something asks to be seen – the shell opens the work area for it */
  reveal: number;
  page: (id: string) => PageTab | undefined;
  newTab: WorkAreaOptions["newTab"];
  select: (key: string) => void;
  close: (key: string) => void;
  /** The tabs the screen starts with, again */
  reset: () => void;
  openNew: () => string;
  /** A New tab turns into an artifact – or hands over to the artifact's tab when it's open already */
  openIn: (key: string, name: string, from?: string) => void;
  edited: (name: string) => boolean;
  memo: (name: string) => unknown;
  setMemo: (name: string, memo: unknown) => void;
  change: (name: string, next: ShellArtifact) => void;
  seed: (name: string, artifact: ShellArtifact) => void;
};

/** The work area's tabs, from useWorkArea – pass it to AppShell as `workspace` */
export type WorkArea = {
  /** Opens an artifact in its own tab (or brings its tab to the front) and opens the work area if it's folded away */
  open: (name: string, from?: string) => void;
  /** Brings one of the screen's own tabs back and to the front */
  show: (id: string) => void;
  /** Opens a New tab */
  openNew: () => void;
  /** An artifact as it is now – with your changes */
  artifact: (name: string) => ShellArtifact | undefined;
  /** For the App Shell */
  readonly state: WorkAreaState;
};
