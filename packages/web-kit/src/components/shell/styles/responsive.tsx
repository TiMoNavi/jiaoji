"use client";

export const responsiveStyles = /* css */ `
/* ---------- Narrow: tablet and phone ---------- */
/* Container queries on the app itself, so a scaled 1440 px preview keeps the desktop layout */

@container ui-as (max-width: 900px) {
  /* The main panel takes the whole width; the sidebar slides in over it as a drawer */
  .ui-as-app > .ui-as-main { grid-row: 1; grid-column: 1 / -1; margin-left: var(--frame-gap); }
  .ui-as-app > .ui-as-side {
    position: absolute;
    z-index: 50;
    top: 0;
    bottom: 0;
    left: 0;
    width: min(264px, calc(100% - 56px));
    padding: 10px 10px 10px 12px;
    border-radius: 0 calc(var(--aui-radius-lg, 10px) + 8px) calc(var(--aui-radius-lg, 10px) + 8px) 0;
    background: var(--page);
    box-shadow: 0 0 0 0.5px var(--line-strong), 0 24px 48px -12px rgba(0, 0, 0, 0.28);
  }
  .ui-as-app:not([data-drawer]) > .ui-as-side {
    visibility: hidden;
    translate: calc(-100% - 24px) 0;
    transition: translate 380ms var(--ease), visibility 0s 380ms;
  }
  .ui-as-app[data-drawer] > .ui-as-side {
    visibility: visible;
    opacity: 1;
    translate: 0 0;
    transition: translate 420ms var(--ease), visibility 0s;
  }
  /* The work area on the right becomes a drawer too, sliding in from the right */
  .ui-as-app[data-panel] { --panel-col: 0px; }
  .ui-as-app[data-panel] > .ui-as-main { grid-column: 1 / -1; margin-right: var(--frame-gap); }
  .ui-as-app > .ui-as-panel {
    /* Out of the grid: absolutely placed against the whole app, not the zero-width column it sits in on wide screens */
    grid-area: auto;
    position: absolute;
    z-index: 50;
    top: 0;
    right: 0;
    bottom: 0;
    width: min(360px, calc(100% - 56px));
    margin: 0;
    padding: 10px 12px 10px 12px;
    border: 0;
    border-radius: calc(var(--aui-radius-lg, 10px) + 8px) 0 0 calc(var(--aui-radius-lg, 10px) + 8px);
    background: var(--panel);
    box-shadow: 0 0 0 0.5px var(--line-strong), 0 24px 48px -12px rgba(0, 0, 0, 0.28);
  }
  .ui-as-app[data-panel="closed"] > .ui-as-panel {
    translate: calc(100% + 24px) 0;
    transition: translate 380ms var(--ease), visibility 0s 380ms;
  }
  .ui-as-app[data-panel="open"] > .ui-as-panel { visibility: visible; opacity: 1; translate: 0 0; transition: translate 420ms var(--ease), visibility 0s; }
  .ui-as-app[data-panel="open"] > .ui-as-scrim { visibility: visible; opacity: 1; transition: opacity 300ms ease, visibility 0s; }
  .ui-as-app > .ui-as-panel-open { right: calc(var(--frame-gap) + 9px); background: var(--panel); }
  .ui-as-app > .ui-as-panel-open:hover { background: var(--chip); }
  /* With the header: the page's part spans the bar; the sidebar's and work area's parts go into their drawers */
  .ui-as-app[data-header] > .ui-as-main { grid-area: 2 / 1 / 3 / -1; }
  .ui-as-app[data-header] > .ui-as-bar--main { grid-area: 1 / 1 / 2 / -1; padding-left: 50px; }
  .ui-as-app[data-header][data-panel] > .ui-as-bar--main { padding-right: 50px; }
  .ui-as-app[data-header] > .ui-as-bar--main { justify-content: center; }
  .ui-as-app[data-header] > :is(.ui-as-bar--side, .ui-as-bar--panel) { display: none; }
  /* The drawers cover the full height, over the bar too – not just their grid row */
  .ui-as-app[data-header] > :is(.ui-as-side, .ui-as-panel) { grid-area: auto; }
  .ui-as-app[data-header] > .ui-as-side > .ui-as-side__head { display: flex; }
  .ui-as-app[data-header] > .ui-as-side > .ui-as-side__search { margin-top: 12px; }
  .ui-as-app[data-header] > .ui-as-panel > .ui-as-panel__head { display: flex; }
  .ui-as-app[data-header] > .ui-as-panel > .ui-as-panel__body { padding-top: 12px; }
  .ui-as-app > .ui-as-scrim {
    display: block;
    position: absolute;
    z-index: 45;
    inset: 0;
    background: rgba(0, 0, 0, 0.28);
    visibility: hidden;
    opacity: 0;
    transition: opacity 300ms ease, visibility 0s 300ms;
  }
  .ui-as-app[data-drawer] > .ui-as-scrim { visibility: visible; opacity: 1; transition: opacity 300ms ease, visibility 0s; }
  :where(.dark, [data-theme="dark"]) .ui-as-app > .ui-as-scrim { background: rgba(0, 0, 0, 0.55); }
  /* The icon to open it always waits in the top left corner of the panel */
  .ui-as-app:not([data-drawer]) > .ui-as-side-open {
    visibility: visible;
    opacity: 1;
    transition: opacity 260ms ease 160ms, visibility 0s;
  }
  /* It stays put while the panel scrolls, so it gets the panel's color behind it */
  .ui-as-app > .ui-as-side-open { left: calc(var(--frame-gap) + 9px); background: var(--panel); }
  .ui-as-app > .ui-as-side-open:hover { background: var(--chip); }
  .ui-as-app[data-header] > :is(.ui-as-side-open, .ui-as-panel-open) {
    display: flex;
    align-items: center;
    gap: 5px;
    width: auto;
    padding: 0 7px;
    white-space: nowrap;
  }
  .ui-as-open-label { display: inline; font-size: 10px; line-height: 1; color: var(--muted); }

  /* Page parts: less padding, toolbars wrap */
  .ui-as-page { padding: 46px 24px 48px; }
  /* File cards fill the cells of the grids the screens switch to */
  .ui-as-main .ui-as-file-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); }
  .ui-as-main .ui-as-file-grid .ui-as-template { width: 100%; }
  .ui-as-main .ui-as-file-grid .ui-as-template__name { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .ui-as-main .ui-as-file-grid .ui-as-meta { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .ui-as-main .ui-as-file-grid .ui-as-meta svg { display: inline-block; vertical-align: -2px; }
  .ui-as-toolbar { flex-wrap: wrap; row-gap: 10px; }
  .ui-as-toolbar__right { flex-wrap: wrap; }
  .ui-as-section-head[data-inline] { flex-wrap: wrap; row-gap: 12px; }
}

@container ui-as (max-width: 600px) {
  .ui-as-app > * { --frame-gap: 6px; }
  /* No room for a submenu beside its menu on a phone: it opens in place, under its item */
  .ui-as-menu__subpanel { position: static; display: none; min-width: 0 !important; margin: 2px 0 4px; padding: 0 0 0 14px; border-radius: 0; background: none; box-shadow: none; }
  .ui-as-menu__subpanel::before { display: none; }
  .ui-as-menu__sub:is(:focus-within, [data-open]) > .ui-as-menu__subpanel { display: block; }
  .ui-as-menu__sub:is(:focus-within, [data-open]) > .ui-as-menu__item > svg:last-child { transform: rotate(90deg); }
  /* A short screen keeps the sidebar for its lists: What's new waits for a wider one */
  .ui-as-news { display: none; }
  .ui-as-app > .ui-as-main { border-radius: calc(var(--aui-radius-lg, 10px) + 1px); }
  .ui-as-page { padding: 52px 16px 40px; }
  .ui-as-page-title { font-size: 20px; line-height: 26px; }
  .ui-as-section-head { margin-top: 32px; }
  /* Toolbars: tabs on their own line, the tools below; search takes what is left */
  .ui-as-toolbar__left, .ui-as-toolbar__right { width: 100%; }
  .ui-as-toolbar__right .ui-as-search { order: 9; flex: 1 1 100%; width: auto !important; }
  .ui-as-toolbar__right > .ui-buttonc:last-child { margin-left: auto; }
  .ui-as-tabs { max-width: 100%; overflow-x: auto; scrollbar-width: none; }
  .ui-as-tabs__tab { flex: none; }
  /* div. – above the item's own padding, below a screen's own rule (e.g. Folder's) */
  div.ui-as-empty { padding: 36px 18px 40px; }
  .ui-as-popover--filter .ui-fmc { width: 300px; }
  .ui-as-main .ui-as-file-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px 10px; }
  .ui-as-main .ui-as-file-grid .ui-as-template__preview { height: 128px; }
}

/* ----- Flat: no panel – the page runs edge to edge next to the sidebar, split by a hairline ----- */
.ui-as-app:is([data-layout="flat"], [data-shell="flat"] :not([data-layout="inset"])) { --frame-gap: 0px; --as-head-edge: 0px; }
.ui-as-app:is([data-layout="flat"], [data-shell="flat"] :not([data-layout="inset"])) > * { --frame-gap: 0px; --as-head-edge: 0px; }

/* Main area: no panel – it fills the rest of the app, a hairline on its left is the only edge */
.ui-as-app:is([data-layout="flat"], [data-shell="flat"] :not([data-layout="inset"])) > .ui-as-main {
  margin: 0;
  border: 0;
  border-left: 1px solid var(--line);
  border-radius: 0;
  background: var(--panel);
}
/* Sidebar collapsed: nothing is left to divide */


/* Work area on the right: flat too – a hairline on the main area's right is its edge */
.ui-as-app:is([data-layout="flat"], [data-shell="flat"] :not([data-layout="inset"]))[data-panel="open"] > .ui-as-main { border-right: 1px solid var(--line); }
/* …and the same white as the main area – no frame of its own */
.ui-as-app:is([data-layout="flat"], [data-shell="flat"] :not([data-layout="inset"])) > .ui-as-panel { width: var(--panel-w, 360px); margin: 0; padding: 10px 10px 10px 10px; border: 0; border-radius: 0; background: var(--panel); }
.ui-as-app:is([data-layout="flat"], [data-shell="flat"] :not([data-layout="inset"])) > .ui-as-panel-open { right: 12px; }

/* Header across the app: the page's and the work area's parts are white like the page, the sidebar's stays gray; no line under it –
   only the page's side lines run on up through the bar */
.ui-as-app:is([data-layout="flat"], [data-shell="flat"] :not([data-layout="inset"]))[data-header] > .ui-as-bar--main { background: var(--panel); border-left: 1px solid var(--line); transition: padding 420ms var(--ease), border-color 260ms ease; }

.ui-as-app:is([data-layout="flat"], [data-shell="flat"] :not([data-layout="inset"]))[data-header][data-panel="open"] > .ui-as-bar--main { border-right: 1px solid var(--line); }
/* The work area's part of the bar is white like the page's – only the sidebar's part stays gray */
.ui-as-app:is([data-layout="flat"], [data-shell="flat"] :not([data-layout="inset"]))[data-header] > .ui-as-bar--panel { background: var(--panel); }
.ui-as-app:is([data-layout="flat"], [data-shell="flat"] :not([data-layout="inset"]))[data-header] > .ui-as-side { padding-top: 2px; }
.ui-as-app:is([data-layout="flat"], [data-shell="flat"] :not([data-layout="inset"]))[data-header] > .ui-as-panel { padding-top: 12px; }

/* The sidebar's rows line up with a page's 46px title on top */
.ui-as-app:is([data-layout="flat"], [data-shell="flat"] :not([data-layout="inset"])) > .ui-as-side { padding: 10px 10px 10px 10px; }

/* The icon that brings the sidebar back sits where the collapse icon was */
.ui-as-app:is([data-layout="flat"], [data-shell="flat"] :not([data-layout="inset"])) > .ui-as-side-open { left: 12px; }

@container ui-as (max-width: 900px) {
  /* Narrow: the main area is the whole app; the drawer slides in flat with a hairline edge */
  .ui-as-app:is([data-layout="flat"], [data-shell="flat"] :not([data-layout="inset"])) > .ui-as-main { margin: 0; border-left: 0; }
  .ui-as-app:is([data-layout="flat"], [data-shell="flat"] :not([data-layout="inset"])) > .ui-as-side {
    border-radius: 0;
    box-shadow: 1px 0 0 var(--line), 0 24px 48px -12px rgba(0, 0, 0, 0.22);
  }
  .ui-as-app:is([data-layout="flat"], [data-shell="flat"] :not([data-layout="inset"])) > .ui-as-side-open { left: 12px; }
  .ui-as-app:is([data-layout="flat"], [data-shell="flat"] :not([data-layout="inset"]))[data-panel] > .ui-as-main { margin: 0; border-right: 0; }
  .ui-as-app:is([data-layout="flat"], [data-shell="flat"] :not([data-layout="inset"])) > .ui-as-panel {
    border-radius: 0;
    box-shadow: -1px 0 0 var(--line), 0 24px 48px -12px rgba(0, 0, 0, 0.22);
  }
  .ui-as-app:is([data-layout="flat"], [data-shell="flat"] :not([data-layout="inset"])) > .ui-as-panel-open { right: 12px; }
  .ui-as-app:is([data-layout="flat"], [data-shell="flat"] :not([data-layout="inset"]))[data-header] > .ui-as-bar--main { border-left: 0; border-right: 0; }
}
@container ui-as (max-width: 600px) {
  .ui-as-app:is([data-layout="flat"], [data-shell="flat"] :not([data-layout="inset"])) > .ui-as-main { border-radius: 0; }
}

/* ----- Work area with tabs, like Codex: a white work area extended upward in light gray – the tabs sit on the gray,
   the active one a white pill, and the white sheet below runs to the panel's edges with only its top corners rounded ----- */
.ui-as-app > .ui-as-panel[data-ws] {
  --asw-tray: linear-gradient(rgba(0, 0, 0, 0.012), rgba(0, 0, 0, 0.012)), var(--panel);
  padding: 0;
  background: var(--asw-tray);
}
:where(.dark, [data-theme="dark"]) .ui-as-app > .ui-as-panel[data-ws] { --asw-tray: linear-gradient(rgba(0, 0, 0, 0.12), rgba(0, 0, 0, 0.12)), var(--panel); }
.ui-as-app:is([data-layout="flat"], [data-shell="flat"] :not([data-layout="inset"])) > .ui-as-panel[data-ws] { padding: 0; background: var(--asw-tray); }
.ui-as-app > .ui-as-panel[data-ws] > .ui-as-panel__head { display: flex; height: var(--as-head-h); padding: 0 6px 0 4px; }
/* The white sheet runs to the panel's edges – only its top corners round off under the tabs; it scrolls up and down
   only – wide content like a sheet scrolls sideways inside itself */
.ui-as-app > .ui-as-panel[data-ws] > .ui-as-panel__body { overflow-x: hidden; overscroll-behavior: none; margin: 0; padding: 16px 14px 14px; border-radius: var(--aui-radius-lg, 10px) var(--aui-radius-lg, 10px) 0 0; background: var(--card); box-shadow: 0 -0.5px 0 var(--line), 0 -1px 2px rgba(0, 0, 0, 0.03); }
/* Flat: the sheet is square – a straight hairline under the tabs, no rounded corners */
.ui-as-app:is([data-layout="flat"], [data-shell="flat"] :not([data-layout="inset"])) > .ui-as-panel[data-ws] > .ui-as-panel__body { border-radius: 0; box-shadow: 0 -1px 0 var(--line); }
/* With the header across the app the tabs stand in the bar's row, at the work area's top */
@container ui-as (min-width: 901px) {
  .ui-as-app[data-header] > .ui-as-panel[data-ws] { grid-area: 1 / 3 / 3 / 4; }
}
.ui-asw-bar { display: flex; flex: 0 1 auto; align-items: center; gap: 2px; min-width: 0; }
.ui-asw-ptabs { display: flex; align-items: center; gap: 2px; min-width: 0; padding: 2px; overflow-x: auto; overscroll-behavior: none; scrollbar-width: none; font-weight: 400; }
/* More tabs behind the end: it fades out */
.ui-asw-ptabs[data-more] { mask-image: linear-gradient(90deg, #000 calc(100% - 16px), transparent); }
.ui-asw-ptabs::-webkit-scrollbar { display: none; }
.ui-asw-ptab-wrap { position: relative; display: flex; flex: 0 1 auto; min-width: 92px; border-radius: calc(var(--aui-radius-sm, 5px) + 2px); transition: background-color 140ms ease; }
.ui-asw-ptab { display: inline-flex; flex: 0 1 auto; align-items: center; gap: 6px; width: 100%; min-width: 0; max-width: 156px; height: 28px; padding: 0 26px 0 10px; border-radius: calc(var(--aui-radius-sm, 5px) + 2px); font-size: 13px; color: var(--muted); transition: background-color 140ms ease, color 140ms ease; }
.ui-asw-ptab > svg { flex: none; color: var(--muted); }
.ui-asw-ptab-wrap:hover > .ui-asw-ptab { color: var(--ink); }
.ui-asw-ptab-wrap:not([data-on]):hover { background: var(--hover); }
/* The active tab: a white pill on the gray */
.ui-asw-ptab-wrap[data-on] { background: var(--card); box-shadow: var(--card-shadow); }
.ui-asw-ptab-wrap[data-on] > .ui-asw-ptab { color: var(--ink); }
/* A faint vertical line between tabs, like Codex – it steps aside next to the active or hovered tab */
.ui-asw-ptab-wrap + .ui-asw-ptab-wrap::before { content: ""; position: absolute; top: 8px; bottom: 8px; left: -1.5px; width: 1px; background: var(--line-strong); pointer-events: none; transition: opacity 140ms ease; }
.ui-asw-ptab-wrap:is([data-on], :hover)::before, .ui-asw-ptab-wrap:is([data-on], :hover) + .ui-asw-ptab-wrap::before { opacity: 0; }
.ui-asw-ptab:focus-visible { outline-offset: -2px; }
/* A name that doesn't fit fades out at its end instead of an … – the fade sits in its right padding, so a name that
   fits shows whole; the × has 28px of its own on the right, the name and its fade end before it */
.ui-asw-ptab__name { min-width: 0; padding-right: 8px; overflow: hidden; white-space: nowrap; mask-image: linear-gradient(90deg, #000 calc(100% - 12px), transparent); }
.ui-asw-ptab__name > * { display: inline; }
.ui-asw-ptab__count { flex: none; margin-left: -6px; padding: 0 5px; border-radius: calc(var(--aui-radius-sm, 5px) - 1px); background: var(--chip); font-size: 11px; font-weight: 500; line-height: 16px; color: var(--muted); font-variant-numeric: tabular-nums; }
.ui-asw-ptab__close { position: absolute; top: 6px; right: 5px; display: grid; place-items: center; width: 16px; height: 16px; border-radius: calc(var(--aui-radius-sm, 5px) - 1px); color: var(--muted); opacity: 0; transition: opacity 120ms ease, background-color 120ms ease; }
.ui-asw-ptab-wrap:is(:hover, [data-on], :focus-within) > .ui-asw-ptab__close { opacity: 1; }
.ui-asw-ptab__close:hover { background: var(--hover); color: var(--ink); }
/* + at the end: a New tab */
.ui-asw-ptab-new { display: grid; flex: none; place-items: center; width: 28px; height: 28px; border-radius: calc(var(--aui-radius-sm, 5px) + 2px); color: var(--muted); transition: background-color 140ms ease, color 140ms ease; }
.ui-asw-ptab-new:hover { background: var(--hover); color: var(--ink); }
.ui-asw-ptab-new:focus-visible { outline-offset: -2px; }
@media (pointer: coarse) {
  .ui-asw-ptab__close { opacity: 1; }
  .ui-asw-ptab-new { width: 36px; height: 36px; }
}
@media (prefers-reduced-motion: reduce) {
  .ui-asw-ptab-wrap, .ui-asw-ptab, .ui-asw-ptab__close, .ui-asw-ptab-new { transition: none; }
}

/* Narrow: the icons and the chats slide in together as one drawer; the page is a whole panel again */
@container ui-as (max-width: 900px) {
  .ui-as-app[data-rail] > .ui-as-side { width: min(320px, calc(100% - 40px)); padding: 0; }
  .ui-as-app[data-rail] .ui-as-side__col { flex: 1; width: auto; min-width: 0; margin: 0; padding: 10px 10px 10px 4px; border: 0; border-radius: 0; background: none; }
  .ui-as-app[data-rail] > .ui-as-main { border-left: 1px solid var(--line); border-radius: var(--radius-panel); }
}`;
