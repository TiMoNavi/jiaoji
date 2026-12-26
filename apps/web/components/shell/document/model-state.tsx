"use client";

import type { DocumentProps } from "./state";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { DOC_IDLE, docHtml, type DocBlock, type DocState } from "./model";

export function useDocumentRefs(options: DocumentProps) {
  const { onChange } = options;
  const ed = useRef<HTMLDivElement>(null);
  const saved = useRef<Range | null>(null);
  const [st, setSt] = useState<DocState>(DOC_IDLE);
  const [count, setCount] = useState({ words: 0, chars: 0 });
  const [link, setLink] = useState<{ url: string; had: boolean; fromKey: boolean } | null>(null);
  const [said, setSaid] = useState("");
  const changeRef = useRef(onChange);
  changeRef.current = onChange;
  return { ed, saved, st, setSt, count, setCount, link, setLink, said, setSaid, changeRef };
}

export function useDocumentContent(
  refs: ReturnType<typeof useDocumentRefs>,
  options: DocumentProps,
) {
  const { ed, setCount } = refs;
  const { doc } = options;
  const measure = () => {
    const t = ed.current?.innerText ?? "";
    setCount({ words: (t.match(/\S+/g) ?? []).length, chars: t.replace(/\n/g, "").length });
  };
  // Filled once – from then on the page is yours, React never writes into it again
  useLayoutEffect(() => {
    if (!ed.current) return;
    ed.current.innerHTML = docHtml(doc);
    measure();
  }, []);

  /** The element the caret is in, if it's inside the page and matches */
  const near = (sel: string) => {
    const el = ed.current;
    const s = window.getSelection();
    const n = s?.anchorNode;
    const at = n instanceof Element ? n : n?.parentElement;
    const hit = at?.closest<HTMLElement>(sel);
    return el && hit && el.contains(hit) && hit !== el ? hit : null;
  };
  return { measure, near };
}

export function useTrackSelection(
  refs: ReturnType<typeof useDocumentRefs>,
  content: ReturnType<typeof useDocumentContent>,
) {
  const { ed, saved, setSt } = refs;
  const { near } = content;
  // The toolbar follows the selection
  useEffect(() => {
    const read = () => {
      const el = ed.current;
      const s = window.getSelection();
      if (!el || !s?.rangeCount || !el.contains(s.anchorNode)) return;
      saved.current = s.getRangeAt(0).cloneRange();
      const blk = near("h1, h2, h3, blockquote");
      const list = near("ul, ol");
      setSt({
        block: (blk?.tagName.toLowerCase() as DocBlock | undefined) ?? "p",
        bold: document.queryCommandState("bold"),
        italic: document.queryCommandState("italic"),
        underline: document.queryCommandState("underline"),
        strike: document.queryCommandState("strikeThrough"),
        code: !!near("code"),
        link: !!near("a"),
        ul: list?.tagName === "UL" && !list.hasAttribute("data-check"),
        ol: list?.tagName === "OL",
        check: !!list?.hasAttribute("data-check"),
      });
    };
    document.addEventListener("selectionchange", read);
    return () => document.removeEventListener("selectionchange", read);
  }, []);
}
