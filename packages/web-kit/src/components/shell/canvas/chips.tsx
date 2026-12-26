"use client";

import { artifactCss } from "../styles/artifact";
import { fileGlyph, middle } from "./glyphs";

/** Artifacts as soft gray file chips – a small two-gray glyph by type; each opens its artifact in the work area */
export function ArtifactChips({
  names,
  onOpen,
}: {
  names: string[];
  onOpen: (name: string) => void;
}) {
  return (
    <div className="ui-asw-files">
      <style href="ui-app-shell-artifacts" precedence="default">
        {artifactCss}
      </style>
      {names.map((f) => (
        <button key={f} type="button" className="ui-asw-file" title={f} onClick={() => onOpen(f)}>
          {fileGlyph(f)}
          <span className="ui-asw-file__name">{middle(f)}</span>
        </button>
      ))}
    </div>
  );
}
