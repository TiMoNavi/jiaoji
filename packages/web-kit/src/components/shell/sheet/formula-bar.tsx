"use client";

import type { SheetState } from "./state";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { cellName, colIndex } from "./model";
import { clamp } from "../layout/limits";

function handleReference(shell: SheetState, e: ReactKeyboardEvent<HTMLInputElement>) {
  const { grid, setSel } = shell.tableState;
  const { nameBox } = shell.editState;
  const { announce } = shell.changes;
  const { R, C } = shell.cells;
  e.stopPropagation();
  if (e.key === "Escape") {
    e.preventDefault();
    grid.current?.focus();
  }
  if (e.key !== "Enter") return;
  e.preventDefault();
  const m = /^\s*([A-Za-z]{1,3})(\d+)(?::([A-Za-z]{1,3})(\d+))?\s*$/.exec(nameBox ?? "");
  if (!m) return announce("Not a cell reference");
  const r = +m[2] - 1;
  const c = colIndex(m[1]);
  setSel({
    r: clamp(r, 0, R - 1),
    c: clamp(c, 0, C - 1),
    r2: clamp(m[4] ? +m[4] - 1 : r, 0, R - 1),
    c2: clamp(m[3] ? colIndex(m[3]) : c, 0, C - 1),
  });
  grid.current?.focus();
}

function renderReference(shell: SheetState) {
  const { nameBox, setNameBox } = shell.editState;
  const { refText } = shell.summary;
  return (
    <input
      className="ui-asw-sh__ref ui-asw-num"
      aria-label="Cell reference – type one to go there"
      value={nameBox ?? refText}
      spellCheck={false}
      onFocus={(e) => {
        setNameBox(refText);
        e.currentTarget.select();
      }}
      onChange={(e) => setNameBox(e.target.value)}
      onBlur={() => setNameBox(null)}
      onKeyDown={(e) => handleReference(shell, e)}
    />
  );
}

export function renderFormulaBar(shell: SheetState) {
  const { barInput, sel } = shell.tableState;
  const { edit, editRef, setEdit } = shell.editState;
  const { get } = shell.cells;
  const { onEditKey } = shell.editKeys;
  const { commitEdit } = shell.draft;
  return (
    <div className="ui-asw-sh__bar">
      {renderReference(shell)}
      <span className="ui-asw-sh__fx" aria-hidden="true">
        fx
      </span>
      <input
        ref={barInput}
        className="ui-asw-sh__formula"
        aria-label={`Contents of ${cellName(sel.r, sel.c)}`}
        value={edit ? edit.text : get(sel.r, sel.c)}
        spellCheck={false}
        onFocus={() =>
          !editRef.current &&
          setEdit({ r: sel.r, c: sel.c, text: get(sel.r, sel.c), mode: "edit", from: "bar" })
        }
        onChange={(e) =>
          setEdit((x) => ({
            ...(x ?? { r: sel.r, c: sel.c, mode: "edit" as const }),
            from: "bar",
            text: e.target.value,
          }))
        }
        onKeyDown={onEditKey}
        onBlur={() => commitEdit(0, 0, false)}
      />
    </div>
  );
}
