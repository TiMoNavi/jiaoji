"use client";

import type { folderContents, useFolderPath, visibleEntries } from "./location";
import type { FolderProps } from "./state";
import type { changeFolder } from "./navigation";
import type { useFolderSelection } from "./selection";
import { entryOf, isFolder, type Entry } from "./entries";
import { useRef } from "react";

export function folderChanges(
  files: ReturnType<typeof folderContents>,
  options: FolderProps,
  pathState: ReturnType<typeof useFolderPath>,
  move: ReturnType<typeof changeFolder>,
  userState: ReturnType<typeof useFolderSelection>,
) {
  const { inside, here } = files;
  const { onChange, entries } = options;
  const { path } = pathState;
  const { announce } = move;
  const { sel, cur } = userState;
  /* Changes to the folder – here, at the path you're in */
  const editHere = (fn: (l: Entry[]) => Entry[], say: string) => {
    const at = (list: Entry[], p: string[]): Entry[] =>
      p.length
        ? list.map((e) => (e.name === p[0] ? { ...e, files: at(inside(e) ?? [], p.slice(1)) } : e))
        : fn(list);
    onChange(at(entries.map(entryOf), path));
    announce(say);
  };
  const free = (want: string) => {
    const taken = new Set(here.map((e) => e.name.toLowerCase()));
    if (!taken.has(want.toLowerCase())) return want;
    const dot = want.lastIndexOf(".") > 0 ? want.lastIndexOf(".") : want.length;
    for (let n = 2; ; n++) {
      const next = `${want.slice(0, dot)} ${n}${want.slice(dot)}`;
      if (!taken.has(next.toLowerCase())) return next;
    }
  };
  const targets = () => (sel.length ? sel : cur ? [cur] : []);
  return { editHere, free, targets };
}

export function useRenameEntry(
  userState: ReturnType<typeof useFolderSelection>,
  pathState: ReturnType<typeof useFolderPath>,
  files: ReturnType<typeof folderContents>,
  move: ReturnType<typeof changeFolder>,
  options: FolderProps,
  actions: ReturnType<typeof folderChanges>,
) {
  const { setRenaming, setSel, setCur, anchor } = userState;
  const { listRef } = pathState;
  const { here } = files;
  const { announce } = move;
  const { lookup, onSeed } = options;
  const { editHere } = actions;
  const renameOnce = useRef<string | null>(null);
  const rename = (from: string, to: string) => {
    if (renameOnce.current !== from) return;
    renameOnce.current = null;
    setRenaming(null);
    const next = to.trim();
    window.setTimeout(() => listRef.current?.focus({ preventScroll: true }));
    if (!next || next === from) return;
    if (here.some((e) => e.name.toLowerCase() === next.toLowerCase() && e.name !== from))
      return announce(`“${next}” is already taken`);
    const a = lookup(from);
    if (a) onSeed(next, a);
    editHere(
      (l) => l.map((e) => (e.name === from ? { ...e, name: next, modified: Date.now() } : e)),
      `Renamed to ${next}`,
    );
    setSel([next]);
    setCur(next);
    anchor.current = next;
  };
  return { renameOnce, rename };
}

export function duplicateEntry(
  actions: ReturnType<typeof folderChanges>,
  options: FolderProps,
  userState: ReturnType<typeof useFolderSelection>,
) {
  const { targets, editHere, free } = actions;
  const { lookup, onSeed } = options;
  const { setSel, setCur } = userState;
  const duplicate = () => {
    const picked = targets();
    if (!picked.length) return;
    const made: string[] = [];
    editHere(
      (l) => {
        const out = [...l];
        for (const n of picked) {
          const e = l.find((x) => x.name === n);
          if (!e) continue;
          const dot = n.lastIndexOf(".") > 0 && !isFolder(e) ? n.lastIndexOf(".") : n.length;
          const copy = free(`${n.slice(0, dot)} copy${n.slice(dot)}`);
          const a = lookup(n);
          if (a) onSeed(copy, a);
          out.push({ ...e, name: copy, modified: Date.now() });
          made.push(copy);
        }
        return out;
      },
      picked.length === 1 ? `Duplicated ${picked[0]}` : `Duplicated ${picked.length} items`,
    );
    setSel(made);
    setCur(made[made.length - 1] ?? null);
  };
  return { duplicate };
}

export function removeEntries(
  actions: ReturnType<typeof folderChanges>,
  visible: ReturnType<typeof visibleEntries>,
  userState: ReturnType<typeof useFolderSelection>,
) {
  const { targets, editHere } = actions;
  const { names } = visible;
  const { setSel, setCur, setLook } = userState;
  const trash = () => {
    const picked = targets();
    if (!picked.length) return;
    const at = names.indexOf(picked[0]);
    const rest = names.filter((n) => !picked.includes(n));
    editHere(
      (l) => l.filter((e) => !picked.includes(e.name)),
      picked.length === 1
        ? `Moved ${picked[0]} to the trash`
        : `Moved ${picked.length} items to the trash`,
    );
    const next = rest[Math.min(at, rest.length - 1)] ?? null;
    setSel(next ? [next] : []);
    setCur(next);
    setLook(false);
  };
  return { trash };
}

export function addFolder(
  actions: ReturnType<typeof folderChanges>,
  pathState: ReturnType<typeof useFolderPath>,
  userState: ReturnType<typeof useFolderSelection>,
) {
  const { free, editHere } = actions;
  const { setQ } = pathState;
  const { setSel, setCur, anchor, setRenaming } = userState;
  const newFolder = () => {
    const n = free("untitled folder");
    editHere(
      (l) => [...l, { name: n, kind: "Folder", files: [], modified: Date.now() }],
      `New folder ${n}`,
    );
    setQ("");
    setSel([n]);
    setCur(n);
    anchor.current = n;
    setRenaming(n);
  };
  return { newFolder };
}
