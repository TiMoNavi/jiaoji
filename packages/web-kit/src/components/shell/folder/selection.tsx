"use client";

import { useEffect, useRef, useState } from "react";
import type { folderChanges } from "./changes";
import type { changeFolder } from "./navigation";
import type { useFolderPath, visibleEntries } from "./location";
import { toClipboard } from "../editing/clipboard";
import { clamp } from "../layout/limits";

export function useFolderSelection() {
  const [sel, setSel] = useState<string[]>([]);
  const [cur, setCur] = useState<string | null>(null);
  const anchor = useRef<string | null>(null);
  const [look, setLook] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const typed = useRef({ text: "", at: 0 });
  const now = Date.now();
  return {
    sel,
    setSel,
    cur,
    setCur,
    anchor,
    look,
    setLook,
    renaming,
    setRenaming,
    said,
    setSaid,
    typed,
    now,
  };
}

export function selectFiles(
  actions: ReturnType<typeof folderChanges>,
  move: ReturnType<typeof changeFolder>,
  userState: ReturnType<typeof useFolderSelection>,
  visible: ReturnType<typeof visibleEntries>,
) {
  const { targets } = actions;
  const { announce } = move;
  const { setSel, anchor, setCur } = userState;
  const { names } = visible;
  const copyNames = () => {
    const picked = targets();
    if (!picked.length) return;
    toClipboard(picked.join("\n"));
    announce(picked.length === 1 ? `Copied “${picked[0]}”` : `Copied ${picked.length} names`);
  };

  const pick = (n: string, how: { shiftKey?: boolean; metaKey?: boolean; ctrlKey?: boolean }) => {
    if (how.metaKey || how.ctrlKey) {
      setSel((s) => (s.includes(n) ? s.filter((x) => x !== n) : [...s, n]));
      anchor.current = n;
    } else if (how.shiftKey && anchor.current && names.includes(anchor.current)) {
      const a = names.indexOf(anchor.current);
      const z = names.indexOf(n);
      setSel(names.slice(Math.min(a, z), Math.max(a, z) + 1));
    } else {
      setSel([n]);
      anchor.current = n;
    }
    setCur(n);
  };
  return { copyNames, pick };
}

export function moveSelection(
  visible: ReturnType<typeof visibleEntries>,
  userState: ReturnType<typeof useFolderSelection>,
  selection: ReturnType<typeof selectFiles>,
  pathState: ReturnType<typeof useFolderPath>,
) {
  const { names } = visible;
  const { cur, anchor } = userState;
  const { pick } = selection;
  const { listRef } = pathState;
  const moveBy = (step: number, extend: boolean) => {
    if (!names.length) return;
    const at = cur ? names.indexOf(cur) : -1;
    const to =
      names[clamp(at < 0 ? (step > 0 ? 0 : names.length - 1) : at + step, 0, names.length - 1)];
    pick(to, { shiftKey: extend });
    if (!extend) anchor.current = to;
  };
  /** How many tiles a row of the icon view holds – ↑ ↓ jump by that */
  const perRow = () => {
    const tiles = [...(listRef.current?.children ?? [])] as HTMLElement[];
    const top = tiles[0]?.offsetTop;
    const n = tiles.findIndex((t) => t.offsetTop !== top);
    return n < 0 ? tiles.length || 1 : n;
  };
  return { moveBy, perRow };
}

export function useFolderFocus(
  userState: ReturnType<typeof useFolderSelection>,
  visible: ReturnType<typeof visibleEntries>,
  pathState: ReturnType<typeof useFolderPath>,
) {
  const { cur, look, setLook } = userState;
  const { optId } = visible;
  const { uid } = pathState;
  useEffect(() => {
    if (cur)
      document.getElementById(optId(cur))?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [cur]);
  // Quick Look closes when you click anywhere else
  useEffect(() => {
    if (!look) return;
    const down = (e: PointerEvent) => {
      const t = e.target as Element;
      if (!t.closest(".ui-asw-ql") && !t.closest(`#${CSS.escape(uid)}-list`)) setLook(false);
    };
    document.addEventListener("pointerdown", down);
    return () => document.removeEventListener("pointerdown", down);
  }, [look, uid]);
}
