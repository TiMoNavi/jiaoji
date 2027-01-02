"use client";

import { number0, type ShellFolderEntry } from "../canvas/content";
import { leadNum } from "../sheet/model";
import type { IconSvgElement } from "@hugeicons/react";
import {
  Calendar03Icon,
  File01Icon,
  HardDriveIcon,
  TextFontIcon,
} from "@hugeicons/core-free-icons";

/* ---------- Folder: a small Finder ---------- */
export type Entry = Exclude<ShellFolderEntry, string>;

export type SortKey = "name" | "kind" | "size" | "modified";

export type FolderMemo = {
  path: string[];
  view: "list" | "icons";
  sort: { key: SortKey; dir: 1 | -1 };
};

export const entryOf = (e: ShellFolderEntry): Entry => (typeof e === "string" ? { name: e } : e);

const extOf = (n: string) => (n.includes(".") ? n.slice(n.lastIndexOf(".") + 1).toLowerCase() : "");

const KINDS: Record<string, string> = {
  md: "Markdown",
  csv: "CSV",
  tsv: "TSV",
  xlsx: "Spreadsheet",
  json: "JSON",
  yaml: "YAML",
  yml: "YAML",
  env: "Environment",
  png: "PNG image",
  jpg: "JPEG image",
  svg: "SVG image",
  pdf: "PDF",
  ts: "TypeScript",
  js: "JavaScript",
  txt: "Plain text",
};

export const isFolder = (e: Entry) => e.kind === "Folder" || !!e.files || !extOf(e.name);

export const kindOf = (e: Entry) =>
  e.kind ??
  (isFolder(e) ? "Folder" : (KINDS[extOf(e.name)] ?? `${extOf(e.name).toUpperCase()} file`));

export const bytesOf = (s: Entry["size"]) =>
  typeof s === "number"
    ? s
    : typeof s === "string"
      ? (leadNum(s) ?? 0) *
        ({ k: 1e3, m: 1e6, g: 1e9 }[/([kmg])b/i.exec(s)?.[1].toLowerCase() ?? ""] ?? 1)
      : -1;

export const sizeText = (e: Entry, inside?: number) => {
  if (isFolder(e))
    return inside === undefined
      ? "--"
      : inside === 1
        ? "1 item"
        : `${number0.format(inside)} items`;
  if (typeof e.size === "string") return e.size;
  if (typeof e.size !== "number") return "--";
  if (e.size < 1000) return `${e.size} bytes`;
  const [n, u] =
    e.size < 1e6
      ? [e.size / 1e3, "KB"]
      : e.size < 1e9
        ? [e.size / 1e6, "MB"]
        : [e.size / 1e9, "GB"];
  return `${n < 10 ? n.toFixed(1).replace(/\.0$/, "") : Math.round(n)} ${u}`;
};

const timeFmt = new Intl.DateTimeFormat("en", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const dayFmt = new Intl.DateTimeFormat("en", { month: "short", day: "numeric" });

const yearFmt = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" });

/** Today, 09:41 · Yesterday, 17:02 · Nov 3 – as Finder says it, a bit shorter */
export const whenText = (m: Entry["modified"], now: number, short = false) => {
  if (m === undefined) return "--";
  const d = new Date(m);
  if (Number.isNaN(+d)) return String(m);
  const day = (t: Date) => new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
  const days = Math.round((day(new Date(now)) - day(d)) / 86_400_000);
  if (days === 0) return short ? timeFmt.format(d) : `Today, ${timeFmt.format(d)}`;
  if (days === 1) return short ? "Yesterday" : `Yesterday, ${timeFmt.format(d)}`;
  return d.getFullYear() === new Date(now).getFullYear() ? dayFmt.format(d) : yearFmt.format(d);
};

export const SORTS: { key: SortKey; label: string; icon: IconSvgElement }[] = [
  { key: "name", label: "Name", icon: TextFontIcon },
  { key: "kind", label: "Kind", icon: File01Icon },
  { key: "size", label: "Size", icon: HardDriveIcon },
  { key: "modified", label: "Date modified", icon: Calendar03Icon },
];
