"use client";

import type { ShellBlock } from "../canvas/content";
import { type KeyboardEvent as ReactKeyboardEvent, type RefObject, useRef, useState } from "react";
import { isMenuKey, useContextMenu } from "./context-menu";
import { toClipboard } from "./clipboard";
import { Wireframe } from "../canvas/glyphs";
import { Copy01Icon, CursorTextIcon } from "@hugeicons/core-free-icons";
import { MOD } from "./keys";

type StillProps = {
  kind: "code" | "image";
  code?: string;
  image?: ShellBlock[];
  name: string;
};

function useSelection({ kind, code }: StillProps) {
  const ref = useRef<HTMLElement>(null);
  const ctx = useContextMenu<"still">();
  const [said, setSaid] = useState("");
  const selectAll = () => {
    const el = ref.current;
    const s = window.getSelection();
    if (!el || !s) return;
    const r = document.createRange();
    r.selectNodeContents(el);
    s.removeAllRanges();
    s.addRange(r);
  };
  const copy = () => {
    const s = window.getSelection();
    const picked = s && !s.isCollapsed && ref.current?.contains(s.anchorNode) ? s.toString() : "";
    toClipboard(
      kind === "code" ? picked || code || "" : (ref.current?.querySelector("svg")?.outerHTML ?? ""),
    );
    setSaid("");
    window.setTimeout(
      () =>
        setSaid(
          picked
            ? "Copied the selection"
            : kind === "code"
              ? "Copied the code"
              : "Copied the image",
        ),
      30,
    );
  };
  return { ref, ctx, said, copy, selectAll };
}

function renderStill(
  { kind, code, name, image }: StillProps,
  { ref, ctx }: ReturnType<typeof useSelection>,
) {
  const menu = (e: { preventDefault: () => void; clientX: number; clientY: number }) => {
    e.preventDefault();
    ctx.open(e.clientX, e.clientY, "still", ref.current);
  };
  const keys = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (!isMenuKey(e)) return;
    e.preventDefault();
    ctx.openOn(ref.current, "still", ref.current);
  };
  return kind === "code" ? (
    <pre
      ref={ref as RefObject<HTMLPreElement>}
      className="ui-asw-art__code"
      tabIndex={0}
      aria-label={`${name}, code`}
      onContextMenu={menu}
      onKeyDown={keys}
    >
      {code}
    </pre>
  ) : (
    <div
      ref={ref as RefObject<HTMLDivElement>}
      className="ui-asw-art__image"
      tabIndex={0}
      role="img"
      aria-label={`${name}, image`}
      onContextMenu={menu}
      onKeyDown={keys}
    >
      <Wireframe blocks={image ?? []} />
    </div>
  );
}

export function StillView(props: StillProps) {
  const { kind, name } = props;
  const selection = useSelection(props);
  const { ctx, said, copy, selectAll } = selection;
  return (
    <>
      {renderStill(props, selection)}
      {ctx.render(() => ({
        label: name,
        items: [
          {
            label: kind === "code" ? "Copy" : "Copy image",
            icon: Copy01Icon,
            keys: `${MOD}C`,
            onSelect: copy,
          },
          ...(kind === "code"
            ? [{ label: "Select all", icon: CursorTextIcon, keys: `${MOD}A`, onSelect: selectAll }]
            : []),
        ],
      }))}
      <span className="ui-asw-sr" role="status" aria-live="polite">
        {said}
      </span>
    </>
  );
}
