"use client";

import { isFolder, kindOf, sizeText, type Entry } from "./entries";
import type { ShellArtifact } from "../canvas/content";
import { Wireframe, fileGlyph } from "../canvas/glyphs";
import { Icon } from "../common/icons";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { makeEval } from "../sheet/evaluation";
import { shown } from "../sheet/cells";
import { docHtml } from "../document/model";
import { useMemo } from "react";

type QuickLookProps = {
  entry: Entry;
  artifact?: ShellArtifact;
  inside?: Entry[];
  onClose: () => void;
};

function renderQuickLookHeader({ entry, inside, onClose }: QuickLookProps) {
  return (
    <header className="ui-asw-ql__head">
      <span className="ui-asw-art__glyph" aria-hidden="true">
        {fileGlyph(isFolder(entry) ? "" : entry.name)}
      </span>
      <span className="ui-asw-art__title">
        <b dir="auto" title={entry.name}>
          {entry.name}
        </b>
        <span>
          {kindOf(entry)}
          <i aria-hidden="true"> · </i>
          {sizeText(entry, inside?.length)}
        </span>
      </span>
      <button
        type="button"
        className="ui-asw-ql__close"
        aria-label="Close Quick Look"
        onClick={onClose}
      >
        <Icon icon={Cancel01Icon} size={12} stroke={2.2} />
      </button>
    </header>
  );
}

function renderQuickTable(
  a: ShellArtifact,
  table: NonNullable<ShellArtifact["table"]>,
  ev: ReturnType<typeof makeEval>,
) {
  return (
    <div className="ui-asw-ql__sheet">
      <table>
        <tbody>
          {table.slice(0, 8).map((row, r) => (
            <tr key={r} data-head={r === 0 || undefined}>
              {row.slice(0, 6).map((v, c) => (
                <td key={c} data-num={typeof ev(r, c) === "number" || undefined}>
                  {shown(v, ev(r, c), a.sheet?.styles?.[`${r}:${c}`]?.format)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function renderPreview(
  { inside, artifact: a }: QuickLookProps,
  ev: ReturnType<typeof makeEval> | null,
) {
  if (inside)
    return (
      <ul className="ui-asw-art__files">
        {inside.map((e) => (
          <li key={e.name}>
            {fileGlyph(isFolder(e) ? "" : e.name)}
            <span dir="auto">{e.name}</span>
          </li>
        ))}
      </ul>
    );
  if (a?.preview) return a.preview;
  if (a?.doc)
    return (
      <div
        className="ui-asw-doc ui-asw-doc--still"
        dangerouslySetInnerHTML={{ __html: docHtml(a.doc) }}
      />
    );
  if (a?.table && ev) return renderQuickTable(a, a.table, ev);
  if (a?.code) return <pre className="ui-asw-art__code">{a.code}</pre>;
  if (a?.image) return <Wireframe blocks={a.image} />;
  return <p className="ui-asw-ql__none">No preview</p>;
}

export function QuickLook(props: QuickLookProps) {
  const { entry, artifact } = props;
  const a = artifact;
  const table = a?.table;
  const ev = useMemo(() => (table ? makeEval((r, c) => table[r]?.[c] ?? "") : null), [table]);
  return (
    <div className="ui-asw-ql" role="dialog" aria-label={`Quick Look: ${entry.name}`}>
      {renderQuickLookHeader(props)}
      <div className="ui-asw-ql__body">{renderPreview(props, ev)}</div>
    </div>
  );
}
