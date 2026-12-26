"use client";

export const artifactCss = /* css */ `
/* Workspace artifacts: the shared viewers in the work area's tabs – document, sheet, folder, code, image, menus */
.ui-as {
  --asw-out: cubic-bezier(0.23, 1, 0.32, 1);
  --asw-wire-ink: rgba(0, 0, 0, 0.42);
  --asw-wire-mid: rgba(0, 0, 0, 0.16);
  --asw-wire-soft: rgba(0, 0, 0, 0.07);
  --asw-grid: rgba(0, 0, 0, 0.08);
  --asw-rim: rgba(0, 0, 0, 0.025);
  /* Selection in a sheet or a folder – the only place the accent tints anything */
  --asw-sel-bg: rgba(0, 96, 226, 0.07);
  --asw-sel-head: rgba(0, 96, 226, 0.1);
  --asw-err: var(--aui-danger, #c4320a);
  /* File glyphs by type: documents blue, sheets green, code orange, folders amber, images pink */
  --asw-file-doc: var(--aui-blue, #0190fe);
  --asw-file-sheet: var(--aui-green, #5fc88a);
  --asw-file-code: var(--aui-orange, #f28a2e);
  --asw-file-folder: var(--aui-amber, #e8b000);
  --asw-file-image: var(--aui-pink, #ee3e9e);
}
:where(.dark, [data-theme="dark"]) .ui-as {
  --asw-wire-ink: rgba(255, 255, 255, 0.5);
  --asw-wire-mid: rgba(255, 255, 255, 0.2);
  --asw-wire-soft: rgba(255, 255, 255, 0.08);
  --asw-grid: rgba(255, 255, 255, 0.09);
  --asw-rim: rgba(255, 255, 255, 0.03);
  --asw-sel-bg: color-mix(in srgb, var(--aui-blue, #4fb0fe) 13%, transparent);
  --asw-sel-head: color-mix(in srgb, var(--aui-blue, #4fb0fe) 20%, transparent);
  --asw-err: var(--aui-red, #ff6b5f);
  --asw-file-doc: var(--aui-blue, #4fb0fe);
  --asw-file-sheet: var(--aui-green, #7dcf9f);
  --asw-file-code: var(--aui-orange, #f2a15c);
  --asw-file-folder: var(--aui-amber, #e6c24d);
  --asw-file-image: var(--aui-pink, #f06db5);
}
.ui-asw-glyph[data-type] { color: var(--asw-file-doc); }
.ui-asw-glyph[data-type="sheet"] { color: var(--asw-file-sheet); }
.ui-asw-glyph[data-type="code"] { color: var(--asw-file-code); }
.ui-asw-glyph[data-type="folder"] { color: var(--asw-file-folder); }
.ui-asw-glyph[data-type="image"] { color: var(--asw-file-image); }
.ui-asw-num { font-variant-numeric: tabular-nums; }
.ui-asw-sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
/* A tab's content: it fills the white sheet, and nothing in it widens the work area */
.ui-asw-pane { display: grid; grid-template-columns: minmax(0, 1fr); min-height: 100%; }
.ui-asw-pane[hidden] { display: none; }
/* Small buttons in the viewers, e.g. the link field's */
.ui-asw-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 28px; padding: 0 10px; border-radius: calc(var(--aui-radius, 7px) - 1px); background: var(--card); box-shadow: var(--card-shadow); font-size: 13px; font-weight: 500; color: var(--ink); white-space: nowrap; transition: box-shadow 140ms ease, background-color 140ms ease; }
.ui-asw-btn:hover { box-shadow: var(--card-shadow-hover); }
.ui-asw-btn--quiet { background: none; box-shadow: none; color: var(--text); }
.ui-asw-btn--quiet:hover { background: var(--chip); box-shadow: none; color: var(--ink); }
.ui-asw-btn:active { transform: scale(0.97); }
/* Images as gray blocks */
.ui-asw-wire { display: block; width: 100%; height: auto; }
.ui-asw-wire__frame { fill: var(--card); stroke: none; }
.ui-asw-wire__block[data-tone="ink"] { fill: var(--asw-wire-ink); }
.ui-asw-wire__block[data-tone="mid"] { fill: var(--asw-wire-mid); }
.ui-asw-wire__block[data-tone="soft"] { fill: var(--asw-wire-soft); }
/* Artifacts: soft gray file chips */
.ui-asw-files { display: flex; flex-wrap: wrap; gap: 6px; }
.ui-asw-file { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; height: 26px; padding: 0 9px 0 7px; border-radius: calc(var(--aui-radius-sm, 5px) + 1px); background: var(--chip); font-size: 12px; color: var(--ink); transition: background-color 140ms ease; }
.ui-asw-file:hover { background: linear-gradient(var(--hover), var(--hover)), var(--chip); }
.ui-asw-file > svg { flex: none; color: var(--muted); }
.ui-asw-file__name { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
/* An opened artifact */
.ui-asw-art { display: flex; flex-direction: column; gap: 16px; padding: 2px 4px 16px; }
.ui-asw-art__head { display: flex; align-items: center; gap: 10px; min-width: 0; }
.ui-asw-art__glyph { display: grid; flex: none; place-items: center; width: 28px; height: 28px; border-radius: 7px; background: var(--chip); color: var(--muted); }
.ui-asw-art__glyph svg { width: 14px; height: 14px; }
.ui-asw-art__title { display: grid; min-width: 0; }
.ui-asw-art__title b { overflow: hidden; font-size: 13px; font-weight: 500; line-height: 18px; white-space: nowrap; text-overflow: ellipsis; color: var(--ink); }
.ui-asw-art__title span { overflow: hidden; font-size: 12px; line-height: 16px; white-space: nowrap; text-overflow: ellipsis; color: var(--muted); }
.ui-asw-art__title i { font-style: normal; color: var(--faint); }
/* Content sits right on the white sheet – a document as plain text, a sheet edge to edge */
.ui-asw-art__doc { font-size: 13px; line-height: 20px; color: var(--text); }
.ui-asw-art__doc h3 { margin: 0 0 8px; font-size: 15px; font-weight: 500; line-height: 22px; color: var(--ink); }
.ui-asw-art__doc p { margin: 0 0 10px; }
.ui-asw-art__doc ul { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
.ui-asw-art__doc li { position: relative; padding-left: 16px; }
.ui-asw-art__doc li::before { content: ""; position: absolute; top: 9px; left: 4px; width: 4px; height: 4px; border-radius: 50%; background: var(--faint); }
.ui-asw-art__code { margin: 0; padding: 14px 16px; border-radius: var(--aui-radius-lg, 10px); background: var(--chip); font-family: var(--aui-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace); font-size: 12px; line-height: 19px; color: var(--ink); white-space: pre-wrap; overflow-wrap: anywhere; }
.ui-asw-art__image { padding: 16px; border-radius: var(--aui-radius-lg, 10px); background: var(--card); box-shadow: var(--card-shadow); }
.ui-asw-art__image .ui-asw-wire { display: block; width: 100%; height: auto; }
.ui-asw-art__files { display: grid; margin: 0; padding: 0; list-style: none; }
.ui-asw-art__files li { display: flex; align-items: center; gap: 8px; min-height: 34px; font-size: 13px; color: var(--ink); }
.ui-asw-art__files li + li { box-shadow: inset 0 0.5px 0 var(--line); }
.ui-asw-art__files svg { flex: none; color: var(--muted); }
.ui-asw-art__files span { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.ui-asw-art__none { margin: 0; font-size: 13px; color: var(--muted); }

/* ---------- Artifact toolbars – compact gray tools, groups apart, a hairline under them edge to edge ---------- */
.ui-asw-tb { position: relative; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin: 0 -18px; padding: 0 12px 8px; box-shadow: inset 0 -0.5px 0 var(--line); }
.ui-asw-tb__group { display: inline-flex; flex: none; align-items: center; gap: 2px; }
.ui-asw-tool-anchor { flex: none; }
.ui-asw-tool { display: inline-flex; flex: none; align-items: center; justify-content: center; gap: 4px; min-width: 28px; height: 28px; padding: 0; border-radius: calc(var(--aui-radius-sm, 5px) + 1px); color: var(--muted); transition: background-color 120ms ease, color 120ms ease; }
.ui-asw-tool--menu { gap: 2px; padding: 0 4px 0 6px; }
.ui-asw-tool--menu > svg:last-child { color: var(--faint); }
.ui-asw-tool:hover { background: var(--hover); color: var(--ink); }
.ui-asw-tool:is([aria-pressed="true"], [aria-expanded="true"]) { background: var(--chip); color: var(--ink); }
.ui-asw-tool[aria-disabled] { opacity: 0.35; cursor: default; }
.ui-asw-tool[aria-disabled]:hover { background: none; color: var(--muted); }
.ui-asw-tool:active:not([aria-disabled]) { transform: scale(0.96); }
.ui-asw-tool__text { padding: 0 2px 0 4px; font-size: 13px; color: var(--text); white-space: nowrap; }
/* The tip under a tool: dark, small, kept inside the toolbar's width */
.ui-asw-tip { position: absolute; z-index: 40; left: 0; display: flex; gap: 6px; padding: 3px 7px; border-radius: 6px; background: var(--ink); font-size: 12px; line-height: 16px; color: var(--card); white-space: nowrap; pointer-events: none; animation: ui-asw-fade 120ms ease both; }
.ui-asw-tip kbd { font: inherit; opacity: 0.6; }

/* ---------- Document ---------- */
.ui-asw-dc { display: flex; flex-direction: column; min-width: 0; }
/* The tools stay at the top while the page scrolls under them */
.ui-asw-dc__tools { position: sticky; top: -16px; z-index: 4; padding-top: 4px; margin-top: -4px; background: var(--card); }
.ui-asw-doc { min-height: 220px; padding: 16px 0 12px; font-size: 13px; line-height: 20px; color: var(--text); outline: none; overflow-wrap: anywhere; cursor: text; }
.ui-as .ui-asw-doc:focus-visible { outline: none; }
.ui-asw-doc > :first-child { margin-top: 0; }
.ui-asw-doc :is(h1, h2, h3) { color: var(--ink); font-weight: 500; }
.ui-asw-doc h1 { margin: 0 0 8px; font-size: 18px; line-height: 26px; letter-spacing: -0.15px; }
.ui-asw-doc h2 { margin: 18px 0 6px; font-size: 15px; line-height: 22px; }
.ui-asw-doc h3 { margin: 14px 0 4px; font-size: 13px; line-height: 20px; }
.ui-asw-doc p { margin: 0 0 10px; }
.ui-asw-doc blockquote { margin: 0 0 10px; padding-left: 12px; box-shadow: inset 2px 0 0 var(--line-strong); color: var(--muted); }
/* Bold in the text is 600: the browser's own bold commands read the weight, so 500 wouldn't toggle off */
.ui-asw-doc :is(b, strong) { font-weight: 600; color: var(--ink); }
.ui-asw-doc a { color: var(--ink); text-decoration: underline; text-decoration-color: var(--line-strong); text-underline-offset: 2px; }
.ui-asw-doc code { padding: 1px 4px; border-radius: calc(var(--aui-radius-sm, 5px) - 1px); background: var(--chip); font-family: var(--aui-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace); font-size: 12px; color: var(--ink); }
.ui-asw-doc :is(ul, ol) { margin: 0 0 10px; padding-left: 20px; }
.ui-asw-doc :is(ul, ol) :is(ul, ol) { margin: 2px 0 0; }
.ui-asw-doc li { margin: 2px 0; padding-left: 2px; }
.ui-asw-doc li::marker { color: var(--faint); }
/* A checklist: a box in front of each item – click it, or ⌘ Enter; done items go gray */
.ui-asw-doc ul[data-check] { padding-left: 0; list-style: none; }
.ui-asw-doc ul[data-check] > li { position: relative; padding-left: 24px; }
.ui-asw-doc ul[data-check] > li::before { content: ""; position: absolute; top: 3px; left: 1px; width: 14px; height: 14px; border-radius: 4px; background: var(--card); box-shadow: inset 0 0 0 1px var(--line-strong), 0 0.5px 1px rgba(0, 0, 0, 0.06); cursor: pointer; transition: background-color 120ms ease, box-shadow 120ms ease; }
.ui-asw-doc ul[data-check] > li[data-done]::before { background: var(--ink); box-shadow: none; }
.ui-asw-doc ul[data-check] > li[data-done]::after { content: ""; position: absolute; top: 6px; left: 6px; width: 3.5px; height: 6.5px; border: solid var(--card); border-width: 0 1.5px 1.5px 0; transform: rotate(45deg); pointer-events: none; }
.ui-asw-doc ul[data-check] > li[data-done] { color: var(--muted); text-decoration: line-through; text-decoration-color: var(--faint); }
.ui-asw-doc--still { min-height: 0; padding: 0; cursor: auto; }
.ui-asw-dc__foot { margin: 0 -18px; padding: 8px 18px 0; font-size: 12px; line-height: 16px; color: var(--faint); box-shadow: inset 0 0.5px 0 var(--line); }
.ui-asw-dc__foot i { font-style: normal; }
/* The link field */
.ui-asw-linkpop { width: min(280px, 80vw); padding: 6px; border-radius: var(--aui-radius-lg, 10px); background: var(--aui-overlay, var(--card)); box-shadow: var(--aui-shadow-popover, 0 0 0 0.5px var(--line-strong), 0 12px 32px -8px rgba(0, 0, 0, 0.16)); }
.ui-asw-linkpop form { display: flex; align-items: center; gap: 6px; }
.ui-asw-linkpop input { flex: 1; min-width: 0; height: 28px; padding: 0 8px; border: 0; border-radius: calc(var(--aui-radius, 7px) - 1px); background: none; box-shadow: inset 0 0 0 0.5px var(--line-strong); font: inherit; font-size: 13px; color: var(--ink); outline: none; }
.ui-asw-linkpop input::placeholder { color: var(--placeholder); }
/* Typing in a field: no ring – the caret shows where you are, the edge only firms up a little */
.ui-asw-linkpop input:is(:focus, :focus-visible) { outline: none; box-shadow: inset 0 0 0 1px var(--line-strong); }
.ui-asw-linkpop .ui-asw-btn { flex: none; }

/* ---------- Sheet ---------- */
.ui-asw-sh { display: flex; flex-direction: column; min-width: 0; }
/* The name box, fx and the formula bar – one hairline field */
.ui-asw-sh__bar { display: grid; grid-template-columns: 64px 22px minmax(0, 1fr); align-items: center; height: 28px; margin: 10px 0; border-radius: calc(var(--aui-radius, 7px) - 1px); box-shadow: inset 0 0 0 0.5px var(--line-strong); font-size: 12px; transition: box-shadow 120ms ease; }
.ui-asw-sh__bar:focus-within { box-shadow: inset 0 0 0 1px var(--line-strong); }
.ui-asw-sh__bar input { min-width: 0; height: 100%; padding: 0 8px; border: 0; background: none; font: inherit; color: var(--ink); outline: none; }
.ui-asw-sh__ref { box-shadow: inset -0.5px 0 0 var(--line-strong); text-align: center; }
.ui-asw-sh__fx { font-size: 12px; font-style: italic; text-align: center; color: var(--faint); }
.ui-asw-sh__formula { padding-left: 2px !important; }
/* The grid edge to edge – it scrolls sideways inside itself, never the panel */
.ui-asw-sh__wrap { position: relative; margin: 0 -18px; overflow-x: auto; overflow-y: hidden; overscroll-behavior-x: none; background: var(--card); scrollbar-width: thin; }
.ui-asw-sh__grid { table-layout: fixed; border-collapse: collapse; font-size: 12px; font-variant-numeric: tabular-nums; outline: none; user-select: none; -webkit-user-select: none; touch-action: manipulation; }
.ui-as .ui-asw-sh__grid:focus-visible { outline: none; }
.ui-asw-sh__grid :is(th, td) { box-sizing: border-box; height: 26px; padding: 0 8px; overflow: hidden; white-space: nowrap; text-overflow: clip; text-align: left; box-shadow: inset -0.5px -0.5px 0 var(--asw-grid); }
.ui-asw-sh__cell { position: relative; color: var(--ink); cursor: cell; }
.ui-asw-sh__cell[data-num] { text-align: right; }
.ui-asw-sh__cell[data-bold] { font-weight: 500; }
.ui-asw-sh__cell[data-err] { color: var(--asw-err); text-align: center; }
.ui-asw-sh__cell[data-sel] { background: var(--asw-sel-bg); }
/* Letters and numbers: a faint gray rim, centered – the selected ones tint */
.ui-asw-sh__grid :is(.ui-asw-sh__corner, .ui-asw-sh__col, .ui-asw-sh__row) { padding: 0; background: var(--asw-rim); font-size: 11px; font-weight: 400; text-align: center; color: var(--faint); cursor: default; transition: background-color 80ms ease, color 80ms ease; }
.ui-asw-sh__grid :is(.ui-asw-sh__col, .ui-asw-sh__corner) { position: relative; height: 22px; overflow: visible; box-shadow: inset -0.5px -0.5px 0 var(--asw-grid), inset 0 0.5px 0 var(--asw-grid); }
.ui-asw-sh__grid :is(.ui-asw-sh__row, .ui-asw-sh__corner) { position: sticky; left: 0; z-index: 2; background: linear-gradient(var(--asw-rim), var(--asw-rim)), var(--card); }
.ui-asw-sh__grid .ui-asw-sh__col[data-on] { background: var(--asw-sel-head); color: var(--ink); }
.ui-asw-sh__grid .ui-asw-sh__row[data-on] { background: linear-gradient(var(--asw-sel-head), var(--asw-sel-head)), var(--card); color: var(--ink); }
.ui-asw-sh__grid .ui-asw-sh__pad { padding: 0; box-shadow: inset 0 -0.5px 0 var(--asw-grid); }
.ui-asw-sh__grid thead .ui-asw-sh__pad { background: var(--asw-rim); box-shadow: inset 0 -0.5px 0 var(--asw-grid), inset 0 0.5px 0 var(--asw-grid); }
/* A column's right edge: drag it, or double-click to fit */
.ui-asw-sh__resize { position: absolute; top: 0; right: -4px; z-index: 3; width: 8px; height: 100%; cursor: col-resize; touch-action: none; }
.ui-asw-sh__resize::after { content: ""; position: absolute; top: 3px; bottom: 3px; left: 3.25px; width: 1.5px; border-radius: 1px; background: var(--accent); opacity: 0; transition: opacity 120ms ease; }
.ui-asw-sh__resize:hover::after { opacity: 1; }
/* The selection's ring with the fill handle – gray while the sheet doesn't have the focus */
.ui-asw-sh__ring { position: absolute; z-index: 1; box-sizing: border-box; box-shadow: inset 0 0 0 2px var(--muted); pointer-events: none; }
.ui-asw-sh:focus-within .ui-asw-sh__ring { box-shadow: inset 0 0 0 2px var(--accent); }
/* A range: a thin ring around it all, the first cell keeps the strong one */
.ui-asw-sh__ring[data-range], .ui-asw-sh:focus-within .ui-asw-sh__ring[data-range] { box-shadow: inset 0 0 0 1px var(--muted); }
.ui-asw-sh:focus-within .ui-asw-sh__ring[data-range] { box-shadow: inset 0 0 0 1px var(--accent); }
.ui-asw-sh__handle { position: absolute; right: -3px; bottom: -3px; width: 6px; height: 6px; background: var(--muted); box-shadow: 0 0 0 1px var(--card); pointer-events: auto; cursor: crosshair; touch-action: none; }
.ui-asw-sh:focus-within .ui-asw-sh__handle { background: var(--accent); }
.ui-asw-sh__fill { position: absolute; z-index: 1; outline: 1px dashed var(--muted); outline-offset: -1px; pointer-events: none; }
/* Writing in a cell: the field sits on it and grows with what you type */
.ui-asw-sh__input { position: absolute; z-index: 3; top: 0; left: 0; box-sizing: border-box; height: 100%; padding: 0 7px; border: 0; background: var(--card); box-shadow: inset 0 0 0 1.5px var(--accent), 0 4px 12px -4px rgba(0, 0, 0, 0.16); font: inherit; color: var(--ink); text-align: left; outline: none; }
/* Sum · Average · Count of the selection, like Excel's status bar */
.ui-asw-sh__status { display: flex; justify-content: flex-end; align-items: center; gap: 14px; height: 28px; margin: 0 -18px; padding: 0 18px; overflow: hidden; font-size: 12px; color: var(--muted); white-space: nowrap; box-shadow: inset 0 0.5px 0 var(--asw-grid); }
.ui-asw-sh__status b { font-weight: 500; color: var(--ink); }

/* ---------- Folder ---------- */
.ui-asw-fd { display: flex; flex-direction: column; min-width: 0; }
.ui-asw-fd__tools { flex-wrap: nowrap; }
.ui-asw-fd__crumbs { display: flex; flex: 1 1 0; align-items: center; min-width: 0; overflow: hidden; }
.ui-asw-fd__crumb { flex: 0 1 auto; min-width: 24px; max-width: 100%; height: 28px; padding: 0 6px; overflow: hidden; border-radius: calc(var(--aui-radius-sm, 5px) + 1px); font-size: 13px; color: var(--muted); white-space: nowrap; text-overflow: ellipsis; transition: background-color 120ms ease, color 120ms ease; }
.ui-asw-fd__crumb:not([aria-current]):hover { background: var(--hover); color: var(--ink); }
.ui-asw-fd__crumb[aria-current] { flex-shrink: 0.2; font-weight: 500; color: var(--ink); cursor: default; }
.ui-asw-fd__sep { display: grid; flex: none; place-items: center; color: var(--faint); }
.ui-asw-fd__search { display: flex; align-items: center; gap: 6px; height: 28px; margin: 10px 0 6px; padding: 0 8px; border-radius: calc(var(--aui-radius, 7px) - 1px); box-shadow: inset 0 0 0 0.5px var(--line-strong); color: var(--faint); transition: box-shadow 120ms ease; }
.ui-asw-fd__search:focus-within { box-shadow: inset 0 0 0 1px var(--line-strong); }
.ui-asw-fd__search > svg { flex: none; }
.ui-asw-fd__search input { flex: 1; min-width: 0; height: 100%; padding: 0; border: 0; background: none; font: inherit; font-size: 13px; color: var(--ink); outline: none; }
.ui-asw-fd__search input::placeholder { color: var(--placeholder); }
/* The list: Name, Size, Modified – fixed rows, hairlines between them */
.ui-asw-fd__head, .ui-asw-fd__row { display: grid; grid-template-columns: minmax(0, 1fr) 64px; column-gap: 10px; align-items: center; padding: 0 8px; }
.ui-asw-fd__head[data-date], .ui-asw-fd__row[data-date] { grid-template-columns: minmax(0, 1fr) 58px 72px; }
@container (min-width: 420px) { .ui-asw-fd__head[data-date], .ui-asw-fd__row[data-date] { grid-template-columns: minmax(0, 1fr) 64px 112px; } }
.ui-asw-fd { container-type: inline-size; }
.ui-asw-fd__head { height: 26px; box-shadow: inset 0 -0.5px 0 var(--line); }
.ui-asw-fd__sort { display: inline-flex; align-items: center; gap: 3px; height: 22px; padding: 0 4px; margin: 0 -4px; border-radius: var(--aui-radius-sm, 5px); font-size: 12px; color: var(--muted); justify-self: start; transition: background-color 120ms ease, color 120ms ease; }
.ui-asw-fd__sort:hover { background: var(--hover); color: var(--ink); }
.ui-asw-fd__sort[data-on] { color: var(--ink); }
.ui-asw-fd__head > .ui-asw-fd__sort:nth-child(2) { justify-self: end; }
/* Free space under the items, like Finder's – a right-click there is about the folder, not an item */
.ui-asw-fd__body { position: relative; min-height: 236px; padding-bottom: 28px; }
.ui-asw-fd__list, .ui-asw-fd__grid { outline: none; }
.ui-as .ui-asw-fd__body [role="listbox"]:focus-visible { outline: none; }
.ui-asw-fd__row { height: 30px; font-size: 13px; color: var(--ink); cursor: default; box-shadow: inset 0 -0.5px 0 var(--line); }
.ui-asw-fd__name { display: flex; align-items: center; gap: 8px; min-width: 0; }
.ui-asw-fd__name > svg { flex: none; width: 14px; height: 14px; color: var(--muted); }
.ui-asw-fd__name > span { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.ui-asw-fd__meta { overflow: hidden; font-size: 12px; color: var(--muted); white-space: nowrap; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
.ui-asw-fd__row > .ui-asw-fd__meta:nth-child(2) { text-align: right; }
.ui-asw-fd__row > .ui-asw-fd__meta:nth-child(3), .ui-asw-fd__head > .ui-asw-fd__sort:nth-child(3) { justify-self: end; text-align: right; }
.ui-asw-fd__row[aria-selected="true"], .ui-asw-fd__tile[aria-selected="true"] { background: var(--asw-sel-bg); }
/* The keyboard's place in the list: an inset ring, only while the list has the keyboard focus */
.ui-asw-fd__body [role="listbox"]:focus-visible [data-cur] { outline: 2px solid var(--ui-as-focus); outline-offset: -2px; }
.ui-as .ui-asw-fd__body [role="listbox"]:focus-visible:not(:has([data-cur])) { outline: 2px solid var(--ui-as-focus); outline-offset: -2px; }
/* Icons: tiles with the glyph and the name under it */
.ui-asw-fd__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 4px; padding: 8px 0 4px; }
.ui-asw-fd__tile { display: flex; flex-direction: column; align-items: center; height: 88px; padding: 10px 4px 6px; border-radius: calc(var(--aui-radius-sm, 5px) + 3px); cursor: default; }
.ui-asw-fd__tile .ui-asw-fd__name { flex-direction: column; gap: 6px; width: 100%; }
.ui-asw-fd__tile .ui-asw-fd__name > svg { width: 36px; height: 36px; }
.ui-asw-fd__tile .ui-asw-fd__name > span { display: -webkit-box; max-width: 100%; font-size: 12px; line-height: 16px; text-align: center; white-space: normal; overflow-wrap: anywhere; -webkit-line-clamp: 2; -webkit-box-orient: vertical; color: var(--ink); }
.ui-asw-fd__empty { margin: 0; padding: 24px 8px; font-size: 13px; text-align: center; color: var(--muted); }
.ui-asw-fd__foot { margin: 8px -18px 0; padding: 8px 18px 0; font-size: 12px; line-height: 16px; text-align: center; color: var(--faint); box-shadow: inset 0 0.5px 0 var(--line); }
/* Quick Look: a card over the list */
.ui-asw-ql { position: absolute; z-index: 5; top: 6px; left: -6px; right: -6px; display: flex; flex-direction: column; max-height: 380px; overflow: hidden; border-radius: calc(var(--aui-radius-lg, 10px) + 2px); background: var(--aui-overlay, var(--card)); box-shadow: var(--aui-shadow-popover, 0 0 0 0.5px var(--line-strong), 0 18px 44px -12px rgba(0, 0, 0, 0.26)); animation: ui-asw-ql 200ms var(--asw-out) both; }
.ui-asw-ql__head { display: flex; flex: none; align-items: center; gap: 10px; min-width: 0; height: 48px; padding: 0 8px 0 12px; box-shadow: inset 0 -0.5px 0 var(--line); }
.ui-asw-ql__head .ui-asw-art__title { flex: 1; }
.ui-asw-ql__close { display: grid; flex: none; place-items: center; width: 24px; height: 24px; border-radius: calc(var(--aui-radius-sm, 5px) + 1px); color: var(--muted); transition: background-color 120ms ease; }
.ui-asw-ql__close:hover { background: var(--hover); color: var(--ink); }
.ui-asw-ql__body { flex: 1; min-height: 0; overflow: auto; padding: 14px 14px 16px; }
.ui-asw-ql__body .ui-asw-wire { display: block; width: 100%; height: auto; }
.ui-asw-ql__none { margin: 0; padding: 28px 0; font-size: 13px; text-align: center; color: var(--muted); }
.ui-asw-ql__sheet { overflow-x: auto; }
.ui-asw-ql__sheet table { border-collapse: collapse; font-size: 12px; font-variant-numeric: tabular-nums; }
.ui-asw-ql__sheet td { height: 24px; padding: 0 8px; white-space: nowrap; color: var(--ink); box-shadow: inset -0.5px -0.5px 0 var(--asw-grid); }
.ui-asw-ql__sheet td[data-num] { text-align: right; }
.ui-asw-ql__sheet tr[data-head] td { font-weight: 500; }
.ui-asw-fd__rename { flex: 1; min-width: 0; height: 22px; margin: 0 -4px; padding: 0 4px; border: 0; border-radius: calc(var(--aui-radius-sm, 5px) - 1px); background: var(--card); box-shadow: inset 0 0 0 1px var(--line-strong); font: inherit; font-size: inherit; color: var(--ink); outline: none; }
.ui-asw-fd__tile .ui-asw-fd__rename { flex: none; width: 100%; margin: 0; text-align: center; font-size: 12px; }
@keyframes ui-asw-ql { from { opacity: 0; transform: scale(0.97) translateY(-4px); } }

/* ---------- Context menus – the shell's menu (.ui-as-menu), placed at the pointer ---------- */
.ui-asw-ctx { position: fixed; z-index: 80; min-width: 200px; max-width: min(300px, calc(100vw - 12px)); animation: ui-asw-ctx 120ms ease both; }
.ui-asw-ctx__row { position: relative; display: block; }
.ui-asw-ctx .ui-as-menu__item[aria-disabled] { opacity: 0.4; cursor: default; }
.ui-asw-ctx .ui-as-menu__item[aria-disabled]:is(:hover, :focus-visible) { background: none; }
.ui-asw-ctx .ui-as-menu__item:focus { outline: none; background: var(--hover); color: var(--ink); }
.ui-asw-ctx .ui-as-menu__item[data-open] { background: var(--hover); color: var(--ink); }
.ui-asw-ctx .ui-as-menu__item[aria-haspopup] > svg:last-child { color: var(--faint); }
.ui-asw-ctx .ui-as-menu__item[data-danger]:is(:hover, :focus) { background: color-mix(in srgb, var(--aui-red, #f04438) 8%, transparent); }
.ui-asw-ctx__sub { position: absolute; z-index: 1; top: -4px; left: calc(100% + 4px); min-width: 224px; }
.ui-asw-ctx__sub[data-flip] { right: calc(100% + 4px); left: auto; }
/* A bridge over the gap, so the pointer can cross to the submenu */
.ui-asw-ctx__sub::before { content: ""; position: absolute; top: 0; bottom: 0; left: -8px; width: 8px; }
.ui-asw-ctx__sub[data-flip]::before { right: -8px; left: auto; }
@keyframes ui-asw-ctx { from { opacity: 0; transform: scale(0.98); } }

@keyframes ui-asw-fade { from { opacity: 0; } }

@media (prefers-reduced-motion: reduce) {
  .ui-asw-ql, .ui-asw-tip, .ui-asw-ctx { animation: none !important; }
  .ui-asw-tool:active:not([aria-disabled]), .ui-asw-btn:active { transform: none; }
}

/* Touch: every control at least 36px */
@media (pointer: coarse) {
  .ui-asw-btn { min-height: 36px; }
  .ui-asw-tool, .ui-asw-fd__crumb { min-width: 36px; height: 36px; }
  .ui-asw-fd__row { height: 40px; }
}

`;
