"use client";

import type { ReactNode } from "react";

export const number0 = new Intl.NumberFormat("en");

/* ---------- Artifacts in the workspace: types and the shared viewers ---------- */

/** One gray block of an image drawn as a wireframe, on a 120 × 80 grid */
export type ShellBlock = {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Corner radius (default 2) */ r?: number;
  tone?: "ink" | "mid" | "soft";
};

/** One entry of a folder: just its name, or with what Finder shows about it */
export type ShellFolderEntry =
  | string
  | {
      name: string;
      /** In bytes – or in words, e.g. "12 KB" */
      size?: number | string;
      /** When it last changed – an ISO date or a timestamp in ms */
      modified?: string | number;
      /** e.g. "YAML" – made up from the extension when left out; "Folder" makes it a folder */
      kind?: string;
      /** A subfolder's own entries – or give the subfolder an artifact of its own, by its name */
      files?: ShellFolderEntry[];
    };

/** How a sheet's cell shows a number */
export type ShellNumberFormat = "general" | "number" | "percent" | "currency";

export type ShellCellStyle = { bold?: boolean; format?: ShellNumberFormat };

/** What an opened artifact shows in its own tab of the Task panel – one of these, by the file's kind */
export type ShellArtifact = {
  /** e.g. "Updated 2h ago" */
  updated?: string;
  /**
   * A document: a title, a few paragraphs and points – points that start with "[ ] " or "[x] " make a checklist.
   * It opens as a page you write in; what you wrote comes back as `html`, which then replaces the rest
   */
  doc?: { title: string; paragraphs?: string[]; bullets?: string[]; html?: string };
  /** A sheet: the first row is the header; a cell that starts with = is a formula */
  table?: string[][];
  /** The sheet's column widths in px and its cell styles by "row:column" (from 0) – set as you work in it */
  sheet?: { widths?: number[]; styles?: Record<string, ShellCellStyle> };
  /** Code or data, shown as is */
  code?: string;
  /** An image, as gray blocks on a 120 × 80 grid – or pass `preview` */
  image?: ShellBlock[];
  /** A folder: what's in it – a name without an extension is a subfolder */
  files?: ShellFolderEntry[];
  /** Your own preview – replaces all of the above */
  preview?: ReactNode;
};
