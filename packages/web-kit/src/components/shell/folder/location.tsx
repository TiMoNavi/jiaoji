"use client";

import type { FolderProps } from "./state";
import { useEffect, useId, useRef, useState } from "react";
import { bytesOf, entryOf, isFolder, kindOf, type Entry, type FolderMemo } from "./entries";
import type { useFolderSelection } from "./selection";

export function useFolderPath(options: FolderProps) {
  const { memo } = options;
  const uid = useId().replace(/:/g, "");
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [path, setPath] = useState<string[]>(memo?.path ?? []);
  const [hist, setHist] = useState<{ back: string[][]; fwd: string[][] }>({ back: [], fwd: [] });
  const [view, setView] = useState<"list" | "icons">(memo?.view ?? "list");
  const [sort, setSort] = useState<FolderMemo["sort"]>(memo?.sort ?? { key: "name", dir: 1 });
  const [q, setQ] = useState("");
  return {
    uid,
    listRef,
    searchRef,
    path,
    setPath,
    hist,
    setHist,
    view,
    setView,
    sort,
    setSort,
    q,
    setQ,
  };
}

export function useRememberFolder(
  pathState: ReturnType<typeof useFolderPath>,
  options: FolderProps,
) {
  const { path, view, sort } = pathState;
  const { onMemo } = options;

  const state = useRef({ path, view, sort });
  state.current = { path, view, sort };
  const memoRef = useRef(onMemo);
  memoRef.current = onMemo;
  useEffect(() => () => memoRef.current(state.current), []);
}

export function folderContents(options: FolderProps, pathState: ReturnType<typeof useFolderPath>) {
  const { lookup, entries } = options;
  const { path } = pathState;
  const inside = (e: Entry) => (e.files ?? lookup(e.name)?.files)?.map(entryOf);
  const listAt = (p: string[]) => {
    let list = entries.map(entryOf);
    for (const seg of p) {
      const e = list.find((x) => x.name === seg);
      const sub = e && inside(e);
      if (!sub) return null;
      list = sub;
    }
    return list;
  };
  const here = listAt(path) ?? entries.map(entryOf);
  return { inside, listAt, here };
}

export function visibleEntries(
  pathState: ReturnType<typeof useFolderPath>,
  files: ReturnType<typeof folderContents>,
  userState: ReturnType<typeof useFolderSelection>,
) {
  const { q, sort, uid } = pathState;
  const { here } = files;
  const { cur } = userState;
  const items = (() => {
    const needle = q.trim().toLowerCase();
    const l = needle ? here.filter((e) => e.name.toLowerCase().includes(needle)) : [...here];
    const by = (a: Entry, b: Entry) => {
      const name = a.name.localeCompare(b.name, "en", { numeric: true, sensitivity: "base" });
      if (sort.key === "kind") return kindOf(a).localeCompare(kindOf(b)) || name;
      if (sort.key === "size") return bytesOf(a.size) - bytesOf(b.size) || name;
      if (sort.key === "modified")
        return (
          (new Date(a.modified ?? 0).getTime() || 0) - (new Date(b.modified ?? 0).getTime() || 0) ||
          name
        );
      return name;
    };
    // Folders stay on top, like Finder's "Keep folders on top"
    return l.sort((a, b) => Number(isFolder(b)) - Number(isFolder(a)) || by(a, b) * sort.dir);
  })();
  const names = items.map((e) => e.name);
  const current = items.find((e) => e.name === cur) ?? null;
  const optId = (n: string) => `${uid}-${names.indexOf(n)}`;
  return { items, names, current, optId };
}
