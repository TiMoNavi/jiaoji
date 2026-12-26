"use client";

import type { IconSvgElement } from "@hugeicons/react";
import {
  Heading01Icon,
  Heading02Icon,
  Heading03Icon,
  QuoteDownIcon,
  TextIcon,
} from "@hugeicons/core-free-icons";
import type { ShellArtifact } from "../canvas/content";

/* ---------- Document: a small Word ---------- */
export type DocBlock = "p" | "h1" | "h2" | "h3" | "blockquote";

export type DocState = {
  block: DocBlock;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  code: boolean;
  link: boolean;
  ul: boolean;
  ol: boolean;
  check: boolean;
};

export const DOC_BLOCKS: { id: DocBlock; label: string; icon: IconSvgElement }[] = [
  { id: "p", label: "Text", icon: TextIcon },
  { id: "h1", label: "Heading 1", icon: Heading01Icon },
  { id: "h2", label: "Heading 2", icon: Heading02Icon },
  { id: "h3", label: "Heading 3", icon: Heading03Icon },
  { id: "blockquote", label: "Quote", icon: QuoteDownIcon },
];

export const DOC_IDLE: DocState = {
  block: "p",
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  code: false,
  link: false,
  ul: false,
  ol: false,
  check: false,
};

export const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** A document as HTML – what you wrote in it, or its title, paragraphs and points; points that start with "[ ] " or "[x] " are a checklist */
export const docHtml = (d: NonNullable<ShellArtifact["doc"]>) => {
  if (d.html !== undefined) return d.html;
  const points = d.bullets ?? [];
  const check = points.length > 0 && points.every((b) => /^\[( |x)\] /i.test(b));
  const list = points.length
    ? check
      ? `<ul data-check>${points.map((b) => `<li${/^\[x\]/i.test(b) ? " data-done" : ""}>${esc(b.slice(4))}</li>`).join("")}</ul>`
      : `<ul>${points.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>`
    : "";
  return [
    `<h1>${esc(d.title)}</h1>`,
    ...(d.paragraphs ?? []).map((p) => `<p>${esc(p)}</p>`),
    list,
  ].join("");
};

/** Markdown as you type: what the line starts with, then a space */
export const MARKS: Record<string, DocBlock | "ul" | "ol" | "check"> = {
  "#": "h1",
  "##": "h2",
  "###": "h3",
  ">": "blockquote",
  "-": "ul",
  "*": "ul",
  "1.": "ol",
  "[ ]": "check",
  "[]": "check",
};
