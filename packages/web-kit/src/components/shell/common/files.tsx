"use client";

import type { ReactNode } from "react";

/* ---------- File cards ---------- */
export type FileType = "DOC" | "PDF" | "XLS";

export type FileItem = { name: string; type: FileType; edited?: string };

/** Badge color and label per file type */
const colors: Record<FileType, "blue" | "rose" | "emerald"> = {
  DOC: "blue",
  PDF: "rose",
  XLS: "emerald",
};

export const fileKind: Record<FileType, string> = {
  DOC: "Document",
  PDF: "PDF",
  XLS: "Spreadsheet",
};

/** A file as a card: preview on a gray stage, name and one line of details below */
export function FileCard({
  file,
  meta,
  onOpen,
}: {
  file: FileItem;
  meta: ReactNode;
  /** Called when the card is clicked or pressed */ onOpen?: (file: FileItem) => void;
}) {
  return (
    <button
      type="button"
      className="ui-as-template"
      title={file.name}
      onClick={onOpen && (() => onOpen(file))}
    >
      <span className="ui-as-template__preview">
        <DocPreview type={file.type} color={colors[file.type]} />
      </span>
      <b className="ui-as-template__name">{file.name}</b>
      <span className="ui-as-meta">{meta}</span>
    </button>
  );
}

/** The lines on each kind of page: one row per array, widths in % */
const docRows: Record<FileType, number[][]> = {
  DOC: [[100], [31, 31, 31], [48, 48], [31, 31, 31], [24, 48, 24], [31, 31]],
  PDF: [[100], [48, 48], [31, 62]],
  XLS: [
    [31, 31, 31],
    [31, 31, 31],
    [31, 31, 31],
    [31, 31, 31],
    [31, 31, 31],
  ],
};

/**
 * File illustration: a small white page with hairline rows of content, its top right corner cut off,
 * and a colored tag with the type overlapping its lower left corner. On hover the page lifts a little.
 */
function DocPreview({ type, color }: { type: FileType; color: "blue" | "rose" | "emerald" }) {
  return (
    <span className="ui-as-doc" data-color={color} aria-hidden="true">
      <span className="ui-as-doc__art">
        <span className="ui-as-doc__page" data-type={type}>
          {type === "PDF" && <span className="ui-as-doc__image" />}
          <span className="ui-as-doc__rows">
            {docRows[type].map((row, r) => (
              <span key={r} className="ui-as-doc__row">
                {row.map((w, k) => (
                  <i key={k} style={{ width: `${w}%` }} />
                ))}
              </span>
            ))}
          </span>
        </span>
        <span className="ui-as-doc__type">{type}</span>
      </span>
    </span>
  );
}
