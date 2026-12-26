"use client";

import {
  sheetCells,
  useRememberSelection,
  useSheetEditor,
  useSheetPointer,
  useTableState,
} from "./use-grid";
import { dragColumn, fitColumn, recordWidths, useSheetColumns } from "./sizing";
import {
  formatSelection,
  removeRowsOrColumns,
  sheetChanges,
  sheetHistory,
  sortAndInsert,
} from "./mutations";
import { jumpCell, moveCell, selectCell, selectRange, useSelectionScroll } from "./selection";
import { editActions, editKeyboard, useStartEdit } from "./edit";
import { copyCells, pasteCells } from "./clipboard";
import { fillCells, useReleasePointer } from "./fill";
import { selectionOutlines, sheetSummary, useCellPositions, useSheetStatistics } from "./status";
import { sheetTools } from "./toolbar";
import { useSheetMenu } from "./menu";
import type { ShellArtifact } from "../canvas/content";
import type { SheetMemo } from "./model";

function useGridContent(options: SheetProps) {
  const tableState = useTableState(options);
  const editState = useSheetEditor();
  const pointerState = useSheetPointer();
  const cells = sheetCells(tableState);
  const columns = useSheetColumns(tableState, options);
  useRememberSelection(tableState, options);
  const changes = sheetChanges(pointerState, options, tableState);
  const history = sheetHistory(tableState, changes);
  const movement = moveCell(cells, tableState);
  const jumpActions = jumpCell(cells);
  useSelectionScroll(tableState, cells);
  return {
    options,
    tableState,
    editState,
    pointerState,
    cells,
    columns,
    changes,
    history,
    movement,
    jumpActions,
  };
}

function useGridEdits(previous: ReturnType<typeof useGridContent>) {
  const { editState, tableState, cells, changes, movement } = previous;
  const editing = useStartEdit(editState, tableState, cells);
  const draft = editActions(editState, cells, changes, tableState, movement);
  const editKeys = editKeyboard(draft, editState);
  const formats = formatSelection(cells, tableState, changes);
  const insertions = sortAndInsert(changes, tableState, cells);
  const deletions = removeRowsOrColumns(cells, tableState, changes, movement);
  return { ...previous, editing, draft, editKeys, formats, insertions, deletions };
}

function useGridPointer(previous: ReturnType<typeof useGridEdits>) {
  const { cells, pointerState, changes, tableState, columns } = previous;
  const copy = copyCells(cells, pointerState, changes);
  const paste = pasteCells(pointerState, tableState, cells, changes);
  const fillAction = fillCells(pointerState, cells, changes, tableState);
  useReleasePointer(pointerState, fillAction);
  const saveWidths = recordWidths(tableState, changes);
  const resizing = dragColumn(tableState, cells, saveWidths);
  const fitActions = fitColumn(tableState, columns, changes);
  return { ...previous, copy, paste, fillAction, saveWidths, resizing, fitActions };
}

function useGridDisplay(previous: ReturnType<typeof useGridPointer>) {
  const {
    editState,
    tableState,
    draft,
    movement,
    pointerState,
    cells,
    options,
    insertions,
    deletions,
  } = previous;
  const points = selectCell(editState, tableState, draft, movement, pointerState);
  const ranges = selectRange(draft, tableState, cells, pointerState);
  const readout = useSheetStatistics(cells, tableState);
  const summary = sheetSummary(readout, cells, tableState);
  const position = useCellPositions(tableState, cells);
  const outlines = selectionOutlines(position, summary, pointerState, cells);
  const tools = sheetTools(tableState, options, insertions, cells, deletions);
  const context = useSheetMenu(cells, tools);
  return { ...previous, points, ranges, readout, summary, position, outlines, tools, context };
}

export function useSheetState(options: SheetProps) {
  const content = useGridContent(options);
  const edits = useGridEdits(content);
  const pointer = useGridPointer(edits);
  return useGridDisplay(pointer);
}

export type SheetState = ReturnType<typeof useSheetState>;

export type SheetProps = {
  name: string;
  table: string[][];
  meta?: ShellArtifact["sheet"];
  width: number;
  memo?: SheetMemo;
  onMemo: (memo: SheetMemo) => void;
  onChange: (table: string[][], sheet: NonNullable<ShellArtifact["sheet"]>) => void;
};
