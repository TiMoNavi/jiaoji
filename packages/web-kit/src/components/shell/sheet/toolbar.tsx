"use client";

import type { sheetCells, useTableState } from "./use-grid";
import type { SheetProps, SheetState } from "./state";
import type { removeRowsOrColumns, sortAndInsert } from "./mutations";
import { colName } from "./model";
import type { MenuItem } from "../menus/items";
import {
  ColumnDeleteIcon,
  Delete02Icon,
  GridTableIcon,
  InsertColumnLeftIcon,
  InsertRowUpIcon,
  Redo02Icon,
  RowDeleteIcon,
  SortingAZ01Icon,
  SortingZA01Icon,
  TextBoldIcon,
  Undo02Icon,
} from "@hugeicons/core-free-icons";
import { MenuTool, Tool, Toolbar } from "../editing/toolbar";
import { MOD, SHIFT } from "../editing/keys";
import { NUM_FMT } from "./cells";
import type { ShellNumberFormat } from "../canvas/content";

export function sheetTools(
  tableState: ReturnType<typeof useTableState>,
  options: SheetProps,
  insertions: ReturnType<typeof sortAndInsert>,
  cells: ReturnType<typeof sheetCells>,
  deletions: ReturnType<typeof removeRowsOrColumns>,
) {
  const { sel, grid } = tableState;
  const { width } = options;
  const { insert } = insertions;
  const { b } = cells;
  const { remove } = deletions;
  const L = colName(sel.c);
  const roomy = width >= 360;
  const rowsCols: MenuItem[] = [
    { label: "Insert row above", icon: InsertRowUpIcon, onSelect: () => insert("row") },
    { label: "Insert column left", icon: InsertColumnLeftIcon, onSelect: () => insert("col") },
    {
      label: b.r1 === b.r2 ? "Delete row" : "Delete rows",
      icon: RowDeleteIcon,
      divider: !roomy,
      onSelect: () => remove("row"),
    },
    {
      label: b.c1 === b.c2 ? "Delete column" : "Delete columns",
      icon: ColumnDeleteIcon,
      onSelect: () => remove("col"),
    },
  ];
  const back = () => window.setTimeout(() => grid.current?.focus({ preventScroll: true }));
  return { L, roomy, rowsCols, back };
}

function renderSheetHistory(shell: SheetState) {
  const { hist } = shell.tableState;
  const { undo, redo } = shell.history;
  return (
    <span className="ui-asw-tb__group">
      <Tool
        icon={Undo02Icon}
        label="Undo"
        keys={`${MOD}Z`}
        disabled={!hist.current.past.length}
        onClick={undo}
      />
      <Tool
        icon={Redo02Icon}
        label="Redo"
        keys={`${SHIFT}${MOD}Z`}
        disabled={!hist.current.future.length}
        onClick={redo}
      />
    </span>
  );
}

function renderSheetFormat(shell: SheetState) {
  const { boldOf } = shell.cells;
  const { sel } = shell.tableState;
  const { toggleBold, setFormat } = shell.formats;
  const { fmt } = shell.summary;
  const { width } = shell.options;
  const { withFocus } = shell.context;
  return (
    <span className="ui-asw-tb__group">
      <Tool
        icon={TextBoldIcon}
        label="Bold"
        keys={`${MOD}B`}
        pressed={boldOf(sel.r, sel.c)}
        onClick={toggleBold}
      />
      <MenuTool
        icon={NUM_FMT[fmt].icon}
        label="Number format"
        text={width >= 400 ? NUM_FMT[fmt].label : undefined}
        items={withFocus(
          (Object.keys(NUM_FMT) as ShellNumberFormat[]).map((f) => ({
            label: NUM_FMT[f].label,
            icon: NUM_FMT[f].icon,
            checked: f === fmt,
            onSelect: () => setFormat(f),
          })),
        )}
      />
    </span>
  );
}

function renderSheetStructure(shell: SheetState) {
  const { roomy, rowsCols } = shell.tools;
  const { insert } = shell.insertions;
  const { withFocus } = shell.context;
  return (
    <span className="ui-asw-tb__group">
      {roomy ? (
        <>
          <Tool icon={InsertRowUpIcon} label="Insert row above" onClick={() => insert("row")} />
          <Tool
            icon={InsertColumnLeftIcon}
            label="Insert column left"
            onClick={() => insert("col")}
          />
          <MenuTool
            icon={Delete02Icon}
            label="Delete"
            items={withFocus(rowsCols.slice(2))}
            align="end"
          />
        </>
      ) : (
        <MenuTool
          icon={GridTableIcon}
          label="Rows and columns"
          items={withFocus(rowsCols)}
          align="end"
        />
      )}
    </span>
  );
}

export function renderSheetToolbar(shell: SheetState) {
  const { L } = shell.tools;
  const { sort } = shell.insertions;

  return (
    <Toolbar label="Sheet" className="ui-asw-sh__tools">
      {renderSheetHistory(shell)}
      {renderSheetFormat(shell)}
      <span className="ui-asw-tb__group">
        <Tool icon={SortingAZ01Icon} label={`Sort A to Z by ${L}`} onClick={() => sort(1)} />
        <Tool icon={SortingZA01Icon} label={`Sort Z to A by ${L}`} onClick={() => sort(-1)} />
      </span>
      {renderSheetStructure(shell)}
    </Toolbar>
  );
}
