"use client";

import type { useFolderSelection } from "./selection";
import type { folderContents, useFolderPath } from "./location";
import type { FolderProps } from "./state";
import { isFolder, type Entry } from "./entries";

export function changeFolder(
  userState: ReturnType<typeof useFolderSelection>,
  files: ReturnType<typeof folderContents>,
  pathState: ReturnType<typeof useFolderPath>,
  options: FolderProps,
) {
  const { setSaid, setLook, setSel, setCur, anchor } = userState;
  const { listAt } = files;
  const { setHist, path, setPath, setQ } = pathState;
  const { name } = options;
  const announce = (text: string) => {
    setSaid("");
    window.setTimeout(() => setSaid(text), 30);
  };
  const go = (next: string[], how: "push" | "back" | "fwd" = "push", focusOn?: string) => {
    if (!listAt(next)) return;
    setHist((h) =>
      how === "push"
        ? { back: [...h.back, path], fwd: [] }
        : how === "back"
          ? { back: h.back.slice(0, -1), fwd: [...h.fwd, path] }
          : { back: [...h.back, path], fwd: h.fwd.slice(0, -1) },
    );
    setPath(next);
    setQ("");
    setLook(false);
    setSel(focusOn ? [focusOn] : []);
    setCur(focusOn ?? null);
    anchor.current = focusOn ?? null;
    const n = listAt(next)!.length;
    announce(`${next.at(-1) ?? name}, ${n === 1 ? "1 item" : `${n} items`}`);
  };
  return { announce, go };
}

export function folderNavigation(
  pathState: ReturnType<typeof useFolderPath>,
  move: ReturnType<typeof changeFolder>,
  files: ReturnType<typeof folderContents>,
  options: FolderProps,
) {
  const { hist, path } = pathState;
  const { go, announce } = move;
  const { inside } = files;
  const { onOpen, onSeed } = options;
  const goBack = () =>
    hist.back.length &&
    go(
      hist.back[hist.back.length - 1],
      "back",
      path.length > hist.back[hist.back.length - 1].length
        ? path[hist.back[hist.back.length - 1].length]
        : undefined,
    );
  const goFwd = () => hist.fwd.length && go(hist.fwd[hist.fwd.length - 1], "fwd");
  const goUp = () => path.length && go(path.slice(0, -1), "push", path[path.length - 1]);
  const open = (e: Entry) =>
    isFolder(e)
      ? inside(e)
        ? go([...path, e.name])
        : announce(`${e.name} is empty`)
      : onOpen(e.name);
  /** A subfolder in its own tab: it takes its entries along */
  const openInTab = (e: Entry) => {
    if (isFolder(e)) {
      const sub = inside(e) ?? [];
      onSeed(e.name, { updated: sub.length === 1 ? "1 item" : `${sub.length} items`, files: sub });
    }
    onOpen(e.name);
  };
  return { goBack, goFwd, goUp, open, openInTab };
}
