"use client";

import type { ShellArtifact } from "./content";
import { fileGlyph } from "./glyphs";
import { Fragment, useRef } from "react";
import { DocEditor } from "../document/editor";
import { SheetView } from "../sheet/grid";
import type { SheetMemo } from "../sheet/model";
import { StillView } from "../editing/still";
import { FolderView } from "../folder/browser";
import type { FolderMemo } from "../folder/entries";
import { useWidth } from "../editing/view";

type ArtifactProps = {
  file: { name: string; from?: string };
  artifact?: ShellArtifact;
  edited: boolean;
  /** Another artifact by its name – for a folder's Quick Look and its subfolders */
  lookup: (name: string) => ShellArtifact | undefined;
  /** Where you were in it – the sheet's selection, the folder's path and view – kept while the screen lives */
  memo?: unknown;
  onMemo: (memo: unknown) => void;
  onChange: (next: ShellArtifact) => void;
  onOpen: (name: string) => void;
  /** Gives a name content when it has none yet – a renamed or duplicated file, a subfolder opened in its own tab */
  onSeed: (name: string, artifact: ShellArtifact) => void;
};

function renderFileHead(file: ArtifactProps["file"], updated?: string) {
  const sub = [file.from, updated].filter(Boolean);
  return (
    <header className="ui-asw-art__head">
      <span className="ui-asw-art__glyph" aria-hidden="true">
        {fileGlyph(file.name)}
      </span>
      <span className="ui-asw-art__title">
        <b dir="auto" title={file.name}>
          {file.name}
        </b>
        {sub.length > 0 && (
          <span>
            {sub.map((x, i) => (
              <Fragment key={i}>
                {i > 0 && <i aria-hidden="true"> · </i>}
                {x}
              </Fragment>
            ))}
          </span>
        )}
      </span>
    </header>
  );
}

function renderDocument(props: ArtifactProps, width: number) {
  const { file, edited, onChange, memo, onMemo } = props;
  const a = props.artifact ?? {};
  if (a.doc)
    return (
      <DocEditor
        name={file.name}
        doc={a.doc}
        edited={edited}
        width={width}
        onChange={(html) => onChange({ ...a, doc: { ...a.doc!, html } })}
      />
    );
  if (a.table)
    return (
      <SheetView
        name={file.name}
        table={a.table}
        meta={a.sheet}
        width={width}
        memo={memo as SheetMemo | undefined}
        onMemo={onMemo}
        onChange={(table, sheet) => onChange({ ...a, table, sheet })}
      />
    );
  if (a.code) return <StillView kind="code" code={a.code} name={file.name} />;
  if (a.image) return <StillView kind="image" image={a.image} name={file.name} />;
  return renderFolder(props, width);
}

function renderFolder(props: ArtifactProps, width: number) {
  const { file, lookup, memo, onMemo, onOpen, onSeed, onChange } = props;
  const a = props.artifact ?? {};
  if (!a.files) return <p className="ui-asw-art__none">No preview for this file yet.</p>;
  return (
    <FolderView
      name={file.name}
      entries={a.files}
      lookup={lookup}
      width={width}
      memo={memo as FolderMemo | undefined}
      onMemo={onMemo}
      onOpen={onOpen}
      onSeed={onSeed}
      onChange={(files) =>
        onChange({
          ...a,
          files,
          updated: files.length === 1 ? "1 item" : `${files.length} items`,
        })
      }
    />
  );
}

export function ArtifactView(props: ArtifactProps) {
  const { file, artifact } = props;
  const a = artifact ?? {};
  const ref = useRef<HTMLDivElement>(null);
  const width = useWidth(ref);
  return (
    <div ref={ref} className="ui-asw-art">
      {renderFileHead(file, a.updated)}
      {a.preview ?? renderDocument(props, width)}
    </div>
  );
}
