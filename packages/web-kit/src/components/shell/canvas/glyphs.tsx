"use client";

import type { IconSvgElement } from "@hugeicons/react";
import {
  File01Icon,
  FileCodeIcon,
  Folder01Icon,
  Image01Icon,
  Table01Icon,
} from "@hugeicons/core-free-icons";
import type { ShellBlock } from "./content";

/* File chips: soft gray, a small two-gray icon by type – like the attachments in Collaboration Stream */
export const middle = (label: string, max = 30) => {
  if (label.length <= max) return label;
  const tail = Math.min(12, Math.floor(max / 2.5));
  return `${label.slice(0, max - tail - 1).trimEnd()}…${label.slice(-tail)}`;
};

/** doc · sheet · code · folder · image – each glyph carries its type, and the type its color (--asw-file-*) */
type GlyphType = "doc" | "sheet" | "code" | "folder" | "image";

const FileGlyph = ({ type = "doc" }: { type?: GlyphType }) => (
  <svg
    className="ui-asw-glyph"
    data-type={type}
    width="12"
    height="12"
    viewBox="0 0 12 12"
    fill="none"
    aria-hidden="true"
  >
    <path
      d="M3.3 1h3.9L10 3.8v6.4c0 .72-.58 1.3-1.3 1.3H3.3c-.72 0-1.3-.58-1.3-1.3V2.3C2 1.58 2.58 1 3.3 1Z"
      fill="currentColor"
      opacity="0.45"
    />
    <path d="M7.2 1v1.8c0 .55.45 1 1 1H10Z" fill="currentColor" />
    <path d="M4 6.6h4M4 8.6h2.6" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
  </svg>
);

const TableGlyph = () => (
  <svg
    className="ui-asw-glyph"
    data-type="sheet"
    width="12"
    height="12"
    viewBox="0 0 12 12"
    fill="none"
    aria-hidden="true"
  >
    <path
      d="M3.3 1h3.9L10 3.8v6.4c0 .72-.58 1.3-1.3 1.3H3.3c-.72 0-1.3-.58-1.3-1.3V2.3C2 1.58 2.58 1 3.3 1Z"
      fill="currentColor"
      opacity="0.45"
    />
    <path d="M7.2 1v1.8c0 .55.45 1 1 1H10Z" fill="currentColor" />
    <rect x="3.4" y="5.6" width="2.3" height="1.6" rx="0.4" fill="currentColor" />
    <rect x="6.3" y="5.6" width="2.3" height="1.6" rx="0.4" fill="currentColor" />
    <rect x="3.4" y="7.8" width="2.3" height="1.6" rx="0.4" fill="currentColor" />
    <rect x="6.3" y="7.8" width="2.3" height="1.6" rx="0.4" fill="currentColor" />
  </svg>
);

const FolderGlyph = () => (
  <svg
    className="ui-asw-glyph"
    data-type="folder"
    width="12"
    height="12"
    viewBox="0 0 12 12"
    fill="none"
    aria-hidden="true"
  >
    <path
      d="M1.4 3.1c0-.72.58-1.3 1.3-1.3h1.72c.38 0 .73.19.94.5l.6.9h3.34c.72 0 1.3.58 1.3 1.3V6H1.4Z"
      fill="currentColor"
    />
    <path
      d="M1 6.95C.86 6.3 1.36 5.7 2.02 5.7h7.96c.66 0 1.16.6 1.02 1.25l-.5 2.4a1.3 1.3 0 0 1-1.27 1.05H2.77A1.3 1.3 0 0 1 1.5 9.35Z"
      fill="currentColor"
      opacity="0.45"
    />
  </svg>
);

/** Sheets get the table, a name without an extension the folder, everything else the page */
/** The tabs keep it quiet: a gray outline icon by type – the colored two-tone glyphs are for the content below */
export const fileOutline = (name: string): IconSvgElement => {
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";
  if (!ext) return Folder01Icon;
  if (["csv", "xls", "xlsx", "ods", "tsv"].includes(ext)) return Table01Icon;
  if (["png", "jpg", "jpeg", "gif", "webp", "svg", "avif"].includes(ext)) return Image01Icon;
  if (
    [
      "json",
      "yaml",
      "yml",
      "js",
      "ts",
      "tsx",
      "jsx",
      "py",
      "sh",
      "toml",
      "sql",
      "css",
      "html",
    ].includes(ext)
  )
    return FileCodeIcon;
  return File01Icon;
};

export const fileGlyph = (name: string) => {
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";
  if (!ext) return <FolderGlyph />;
  if (["csv", "xls", "xlsx", "ods", "tsv"].includes(ext)) return <TableGlyph />;
  if (["png", "jpg", "jpeg", "gif", "webp", "svg", "avif"].includes(ext))
    return <FileGlyph type="image" />;
  if (
    [
      "json",
      "yaml",
      "yml",
      "js",
      "ts",
      "tsx",
      "jsx",
      "py",
      "sh",
      "toml",
      "sql",
      "css",
      "html",
    ].includes(ext)
  )
    return <FileGlyph type="code" />;
  return <FileGlyph />;
};

export function Wireframe({ blocks }: { blocks: ShellBlock[] }) {
  return (
    <svg
      className="ui-asw-wire"
      viewBox="0 0 120 80"
      aria-hidden="true"
      preserveAspectRatio="xMidYMid meet"
    >
      <rect className="ui-asw-wire__frame" x="0.5" y="0.5" width="119" height="79" rx="6" />
      {blocks.map((b, i) => (
        <rect
          key={i}
          className="ui-asw-wire__block"
          data-tone={b.tone ?? "soft"}
          x={b.x}
          y={b.y}
          width={b.w}
          height={b.h}
          rx={b.r ?? 2}
        />
      ))}
    </svg>
  );
}
