"use client";

import type { SheetState } from "./state";
import { NUM_W, colName } from "./model";

export function renderColWidths(shell: SheetState) {
  const { C, wOf } = shell.cells;
  return (
    <colgroup>
      <col style={{ width: NUM_W }} />
      {Array.from({ length: C }, (_, c) => (
        <col key={c} style={{ width: wOf(c) }} />
      ))}
      <col />
    </colgroup>
  );
}

export function renderColumnNames(shell: SheetState) {
  const { commitEdit } = shell.draft;
  const { setSel } = shell.tableState;
  const { R, C } = shell.cells;

  return (
    <thead>
      <tr role="row" aria-rowindex={1}>
        <th
          className="ui-asw-sh__corner"
          role="columnheader"
          aria-label="Select all"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            commitEdit(0, 0, false);
            setSel({ r: 0, c: 0, r2: R - 1, c2: C - 1 });
          }}
        />
        {Array.from({ length: C }, (_, c) => renderColumnHeader(shell, c))}
        <th className="ui-asw-sh__pad" aria-hidden="true" />
      </tr>
    </thead>
  );
}

function renderColumnHeader(shell: SheetState, c: number) {
  const { b, R } = shell.cells;
  const { pointCol } = shell.ranges;
  const { within } = shell.context;
  const { setSel } = shell.tableState;
  const { drag } = shell.pointerState;
  const { resize } = shell.resizing;
  const { autofit } = shell.fitActions;
  return (
    <th
      key={c}
      className="ui-asw-sh__col"
      role="columnheader"
      aria-label={`Column ${colName(c)}`}
      data-on={(c >= b.c1 && c <= b.c2) || undefined}
      onPointerDown={(e) => pointCol(c, e)}
      onContextMenu={() =>
        !within(0, c) || b.r1 !== 0 || b.r2 !== R - 1
          ? setSel({ r: 0, c, r2: R - 1, c2: c })
          : undefined
      }
      onPointerEnter={() => drag.current === "cols" && setSel((s) => ({ ...s, c2: c }))}
    >
      {colName(c)}
      <span
        className="ui-asw-sh__resize"
        aria-hidden="true"
        onPointerDown={resize(c)}
        onDoubleClick={() => autofit(c)}
      />
    </th>
  );
}
