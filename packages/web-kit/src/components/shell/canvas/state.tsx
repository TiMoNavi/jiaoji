"use client";

import type {
  OpenTab,
  PageTab,
  WorkArea,
  WorkAreaOptions,
  WorkAreaState,
  WorkAreaTab,
} from "./types";
import { createContext, useContext, useId, useRef, useState } from "react";
import type { ShellArtifact } from "./content";

const tabIdOf = (t: WorkAreaTab) => (t.artifact !== undefined ? (t.id ?? t.artifact) : t.id);

export const isWorkArea = (w: unknown): w is WorkArea =>
  !!w && typeof w === "object" && "state" in w && "open" in w;

function useCanvasTabs({
  tabs: pages = [],
  defaultTabs,
  initialTabs,
  newTab = {},
}: WorkAreaOptions) {
  const uid = useId().replace(/:/g, "");
  const fresh = useRef(0);
  const defaultsOf = (start = false): OpenTab[] => {
    const ids =
      (start ? initialTabs : undefined) ??
      defaultTabs ??
      (pages.length ? pages.map(tabIdOf) : ["new"]);
    return ids.flatMap((id): OpenTab[] => {
      if (id === "new") return newTab === false ? [] : [{ key: `n:${++fresh.current}` }];
      const t = pages.find((x) => tabIdOf(x) === id);
      if (!t) return [];
      return t.artifact !== undefined
        ? [{ key: `a:${t.artifact}`, artifact: t.artifact, from: t.from }]
        : [{ key: `p:${t.id}`, page: t.id }];
    });
  };
  const [s, setS] = useState<{ tabs: OpenTab[]; active: string | null }>(() => {
    const tabs = defaultsOf(true);
    return { tabs, active: tabs[0]?.key ?? null };
  });
  const [reveal, setReveal] = useState(0);
  return { uid, fresh, defaultsOf, s, setS, reveal, setReveal, pages, newTab };
}

type CanvasTabs = ReturnType<typeof useCanvasTabs>;

function useCanvasFiles({ artifacts = {}, onArtifactChange }: WorkAreaOptions) {
  // What you changed in an artifact – by file name, so it outlives its tab: switch away, close it, open it again
  const [edits, setEdits] = useState<Record<string, ShellArtifact>>({});
  // Where you were in one – the sheet's selection, the folder's path, view and sort
  const [memos, setMemos] = useState<Record<string, unknown>>({});
  // Content for names that had none: a renamed or duplicated file, a subfolder opened in its own tab
  const [seeds, setSeeds] = useState<Record<string, ShellArtifact>>({});
  const artifact = (name: string) => edits[name] ?? seeds[name] ?? artifacts[name];
  const changes: Pick<WorkAreaState, "edited" | "memo" | "setMemo" | "change" | "seed"> = {
    edited: (name) => name in edits,
    memo: (name) => memos[name],
    setMemo: (name, m) => setMemos((x) => ({ ...x, [name]: m })),
    change: (name, next) => {
      setEdits((e) => ({ ...e, [name]: next }));
      onArtifactChange?.(name, next);
    },
    seed: (name, a) =>
      setSeeds((x) => (x[name] || edits[name] || artifacts[name] ? x : { ...x, [name]: a })),
  };
  return { artifact, changes };
}

function openActions(
  { fresh, setS, defaultsOf, setReveal }: CanvasTabs,
  onOpenArtifact: WorkAreaOptions["onOpenArtifact"],
) {
  const open = (name: string, from?: string) => {
    onOpenArtifact?.(name, from);
    const key = `a:${name}`;
    setS((x) => {
      // Opened after the last tab was closed: the screen's own tabs come back with it
      const base = x.tabs.length ? x.tabs : defaultsOf();
      return {
        tabs: base.some((t) => t.key === key) ? base : [...base, { key, artifact: name, from }],
        active: key,
      };
    });
    setReveal((n) => n + 1);
  };
  const show = (id: string) => {
    const key = `p:${id}`;
    setS((x) => ({
      tabs: x.tabs.some((t) => t.key === key) ? x.tabs : [...x.tabs, { key, page: id }],
      active: key,
    }));
    setReveal((n) => n + 1);
  };
  const openNew = () => {
    const key = `n:${++fresh.current}`;
    setS((x) => ({ tabs: [...x.tabs, { key }], active: key }));
    setReveal((n) => n + 1);
    return key;
  };
  return { open, show, openNew };
}

function tabActions({
  setS,
  defaultsOf,
}: CanvasTabs): Pick<WorkAreaState, "select" | "close" | "reset"> {
  return {
    select: (key) => setS((x) => ({ ...x, active: key })),
    close: (key) =>
      setS((x) => {
        const at = x.tabs.findIndex((t) => t.key === key);
        if (at < 0) return x;
        const rest = x.tabs.filter((t) => t.key !== key);
        // Its neighbour comes to the front – the one after it, or the one before at the end
        return {
          tabs: rest,
          active: x.active === key ? (rest[Math.min(at, rest.length - 1)]?.key ?? null) : x.active,
        };
      }),
    reset: () =>
      setS(() => {
        const tabs = defaultsOf();
        return { tabs, active: tabs[0]?.key ?? null };
      }),
  };
}

function openInTab(
  { setS }: CanvasTabs,
  onOpenArtifact: WorkAreaOptions["onOpenArtifact"],
): WorkAreaState["openIn"] {
  return (from, name, origin) => {
    onOpenArtifact?.(name, origin);
    const key = `a:${name}`;
    setS((x) =>
      x.tabs.some((t) => t.key === key)
        ? { tabs: x.tabs.filter((t) => t.key !== from), active: key }
        : {
            tabs: x.tabs.map((t) => (t.key === from ? { key, artifact: name, from: origin } : t)),
            active: key,
          },
    );
  };
}

export function useWorkArea(options: WorkAreaOptions = {}): WorkArea {
  const tabs = useCanvasTabs(options);
  const { uid, s, reveal, pages, newTab } = tabs;
  const { artifact, changes } = useCanvasFiles(options);
  const { loading = false, onOpenArtifact } = options;
  const { open, show, openNew } = openActions(tabs, onOpenArtifact);
  const state: WorkAreaState = {
    uid,
    loading,
    tabs: s.tabs,
    active: s.tabs.some((t) => t.key === s.active) ? s.active : (s.tabs[0]?.key ?? null),
    reveal,
    page: (id) => pages.find((p): p is PageTab => p.artifact === undefined && p.id === id),
    newTab,
    ...tabActions(tabs),
    openNew,
    openIn: openInTab(tabs, onOpenArtifact),
    ...changes,
  };
  return { open, show, openNew: () => void openNew(), artifact, state };
}

export const WorkAreaContext = createContext<WorkArea | null>(null);

/** The work area's tabs from inside the page – e.g. to open an artifact from a chip deep in a message: useShellWorkArea()?.open(name) */
export const useShellWorkArea = () => useContext(WorkAreaContext);
