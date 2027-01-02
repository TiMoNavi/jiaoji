"use client";

import { type SheetProps, type SheetState, useSheetState } from "./state";
import { statFmt } from "./cells";
import { number0 } from "../canvas/content";
import { renderSheetToolbar } from "./toolbar";
import { renderFormulaBar } from "./formula-bar";
import { renderGrid, renderHandles } from "./body";
import { sheetMenu } from "./menu";

function renderStatus(shell: SheetState) {
  const { stats } = shell.readout;
  const { said } = shell.pointerState;
  return (
    <>
      {" "}
      <div className="ui-asw-sh__status ui-asw-num" aria-hidden={!stats || undefined}>
        {stats && (
          <>
            <span>
              Sum <b>{statFmt.format(stats.sum)}</b>
            </span>
            <span>
              Average <b>{statFmt.format(stats.avg)}</b>
            </span>
            <span>
              Count <b>{number0.format(stats.n)}</b>
            </span>
          </>
        )}
      </div>
      <span className="ui-asw-sr" role="status" aria-live="polite">
        {said}
      </span>
    </>
  );
}

function renderSheet(shell: SheetState) {
  const { wrap } = shell.tableState;
  const { ctx } = shell.context;
  const { refText } = shell.summary;

  return (
    <div className="ui-asw-sh">
      {renderSheetToolbar(shell)}
      {renderFormulaBar(shell)}
      <div ref={wrap} className="ui-asw-sh__wrap">
        {renderGrid(shell)}
        {renderHandles(shell)}
      </div>
      {ctx.render(() => ({ label: `${refText}`, items: sheetMenu(shell) }))}
      {renderStatus(shell)}
    </div>
  );
}

export function SheetView(props: SheetProps) {
  return renderSheet(useSheetState(props));
}
