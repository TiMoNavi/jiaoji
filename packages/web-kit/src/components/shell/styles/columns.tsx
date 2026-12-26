"use client";

export const columnsStyles = /* css */ `
/* ---------- Resizing ---------- */

/* A 12px strip centred on the main area's edge; on hover a darker line runs along the page's edge, fading to nothing
   at both ends – so it meets the rounded corners of the inset panel softly */
.ui-as-resizer {
  position: absolute;
  z-index: 15;
  top: calc(var(--bar-h, 0px) + var(--frame-gap));
  bottom: var(--frame-gap);
  width: 12px;
  cursor: col-resize;
  touch-action: none;
  outline: none;
}
.ui-as-resizer[data-edge="left"] { left: calc(var(--side-w, 272px) - 6px); }
/* Centred on the work area's left edge – inset it sits half a gap off the page, flat it touches it */
.ui-as-resizer[data-edge="right"] { right: calc(var(--panel-w, 360px) - var(--frame-gap) / 2 - 6px); }
.ui-as-app:is([data-layout="flat"], [data-shell="flat"] :not([data-layout="inset"])) > .ui-as-resizer[data-edge="right"] { right: calc(var(--panel-w, 360px) - 6px); }
.ui-as-resizer::after {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  background: linear-gradient(to bottom, transparent, var(--edge-active) 22%, var(--edge-active) 78%, transparent);
  opacity: 0;
  transition: opacity 180ms ease;
}
/* Exactly on a border: the page's left edge on the left, the work area's left edge on the right */
.ui-as-resizer[data-edge="left"]::after { left: 6px; }
.ui-as-resizer[data-edge="right"]::after { left: 6px; }
.ui-as-app:is([data-layout="flat"], [data-shell="flat"] :not([data-layout="inset"])) > .ui-as-resizer[data-edge="right"]::after { left: 5px; }
.ui-as-resizer:hover::after { opacity: 1; transition-delay: 100ms; }
.ui-as-resizer:focus-visible::after, .ui-as-resizer[data-dragging]::after { opacity: 1; transition-delay: 0ms; }

/* ---------- Work area on the right ---------- */

/* Sits on the gray page like the sidebar, mirrored; the main area gives up its right gap to it */
.ui-as-app[data-panel] > .ui-as-main { grid-column: 2; }
.ui-as-app[data-panel="open"] > .ui-as-main { margin-right: 0; }
/* Inset: the work area is a rounded white panel of its own, like the main area */
.ui-as-panel {
  grid-column: 3;
  grid-row: 1;
  display: flex;
  flex-direction: column;
  /* Half the gap towards the main area, the full one to the window's edges */
  width: calc(var(--panel-w, 360px) - 1.5 * var(--frame-gap));
  min-height: 0;
  margin: var(--frame-gap) var(--frame-gap) var(--frame-gap) calc(var(--frame-gap) / 2);
  padding: 10px 10px 10px 12px;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: var(--radius-panel);
  background: var(--panel);
  transition: opacity 260ms ease, translate 420ms var(--ease), visibility 0s;
}
.ui-as-app[data-panel="closed"] > .ui-as-panel {
  visibility: hidden;
  opacity: 0;
  translate: 16px 0;
  transition: opacity 200ms ease, translate 420ms var(--ease), visibility 0s 420ms;
}
.ui-as-panel__head {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  height: 28px;
  padding-left: 6px;
}
.ui-as-panel__title { display: flex; align-items: center; gap: 8px; min-width: 0; overflow: hidden; font-size: 13px; font-weight: 500; color: var(--ink); white-space: nowrap; text-overflow: ellipsis; }
/* A plain text heading needs a block box for its … */
.ui-as-panel__title:not(:has(> *)) { display: block; }
.ui-as-panel__body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; margin: 0 -2px; padding: 12px 2px 4px; }

/* Its icon waits in the top right corner of the main area while it's closed */
.ui-as-panel-open {
  position: fixed;
  z-index: 20;
  top: calc(var(--frame-gap) + var(--as-head-edge) + (var(--as-head-h) - 28px) / 2);
  right: calc(var(--frame-gap) + 9px);
  visibility: hidden;
  opacity: 0;
  transition: opacity 200ms ease, visibility 0s 200ms;
}
.ui-as-app[data-panel="closed"] > .ui-as-panel-open {
  visibility: visible;
  opacity: 1;
  transition: opacity 260ms ease 160ms, visibility 0s;
}

/* ---------- Header across the app ---------- */

/* One bar over everything: a row of its own on top, split into the sidebar's, the page's and the work area's part */
.ui-as-app[data-header] { --bar-h: var(--as-head-h); grid-template-rows: var(--bar-h) minmax(0, 1fr); }
.ui-as-app[data-header] > .ui-as-bar--side { grid-area: 1 / 1; }
.ui-as-app[data-header] > .ui-as-bar--main { grid-area: 1 / 2; }
.ui-as-app[data-header] > .ui-as-bar--panel { grid-area: 1 / 3; }
.ui-as-app[data-header] > .ui-as-side { grid-area: 2 / 1; }
.ui-as-app[data-header] > .ui-as-main { grid-area: 2 / 2; margin-top: 0; }
.ui-as-app[data-header] > .ui-as-panel { grid-area: 2 / 3; }
.ui-as-bar {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  height: var(--bar-h);
  overflow: hidden;
  transition: padding 420ms var(--ease), opacity 260ms ease;
}
.ui-as-bar--side { padding: 0 10px; }
.ui-as-bar--side > :last-child { margin-left: auto; }
.ui-as-bar--side > .ui-as-anchor { display: flex; min-width: 0; }
.ui-as-app[data-header] > .ui-as-side > .ui-as-side__search { margin-top: 0; }
.ui-as-bar--main { justify-content: space-between; gap: 12px; padding: 0 12px 0 18px; }
.ui-as-bar--panel { justify-content: space-between; padding: 0 10px 0 16px; }
.ui-as-bar__title { display: flex; align-items: center; gap: 6px; min-width: 0; font-size: 13px; font-weight: 500; color: var(--ink); white-space: nowrap; }
.ui-as-bar__title > * { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.ui-as-bar__actions { display: flex; flex: none; align-items: center; gap: 2px; }
.ui-as-bar__pick { display: flex; align-items: center; gap: 6px; min-width: 0; height: 30px; margin-left: -8px; padding: 0 8px; border-radius: calc(var(--aui-radius-sm, 5px) + 3px); color: var(--ink); }
.ui-as-bar__pick > span { overflow: hidden; text-overflow: ellipsis; }
.ui-as-bar__pick svg { color: var(--faint); }
.ui-as-bar__pick:hover { background: var(--hover); }
/* The sidebar's head – workspace and collapse – moves into the bar; the search field leads the sidebar */
.ui-as-app[data-header] > .ui-as-side > .ui-as-side__head,
.ui-as-app[data-header] > .ui-as-panel > .ui-as-panel__head { display: none; }
.ui-as-app[data-header] > .ui-as-panel > .ui-as-panel__body { padding-top: 2px; }
/* Folded away: the work area's part of the bar goes with it */
.ui-as-app[data-header][data-panel="closed"] > .ui-as-bar--panel { opacity: 0; }
.ui-as-app[data-header][data-panel="closed"] > .ui-as-bar--main { padding-right: 50px; }
.ui-as-app[data-header] > :is(.ui-as-side-open, .ui-as-panel-open) { top: calc((var(--bar-h) - 28px) / 2); }
.ui-as-open-label { display: none; }

/* A page that is just one centred block, e.g. an empty state */
.ui-as-center { display: grid; place-items: center; min-height: 100%; padding: 48px 32px; }

/* ---------- Double sidebar (rail), like Codex and ChatGPT ---------- */
/* A column of icons on the gray page, and the chats in a light gray column inside the main area, split by a line */
.ui-as-app[data-rail] { --rail-w: 52px; --side-col: calc(var(--rail-w) + var(--side-w, 272px)); }
.ui-as-app[data-rail] > .ui-as-side { flex-direction: row; width: 100%; padding: 0; overflow: hidden; }
.ui-as-app[data-rail] > .ui-as-resizer[data-edge="left"] { left: calc(var(--rail-w) + var(--side-w, 272px) - 6px); }
.ui-as-rail { display: flex; flex: none; flex-direction: column; align-items: center; gap: 2px; width: var(--rail-w); min-height: 0; padding: calc(var(--frame-gap) + 4px) 0 calc(var(--frame-gap) + 2px); overflow-y: auto; scrollbar-width: none; }
/* Many icons in a short window: the column scrolls, the account stays reachable at its end */
.ui-as-rail::-webkit-scrollbar { display: none; }
.ui-as-rail > .ui-as-anchor { display: flex; }
.ui-as-rail__logo { display: grid; place-items: center; width: 30px; height: 30px; margin-bottom: 4px; border-radius: 9px; background: var(--panel); box-shadow: 0 0 0 0.5px var(--line-strong), 0 1px 2px rgba(0, 0, 0, 0.05); font-size: 12px; font-weight: 600; color: var(--ink); transition: box-shadow 140ms ease; }
.ui-as-rail__logo:hover { box-shadow: 0 0 0 0.5px var(--line-strong), 0 2px 6px -2px rgba(0, 0, 0, 0.14); }
.ui-as-rail__item { position: relative; display: grid; flex: none; place-items: center; width: 34px; height: 34px; border-radius: calc(var(--aui-radius-sm, 5px) + 4px); color: var(--muted); transition: background-color 120ms ease, color 120ms ease; }
.ui-as-rail__item:hover { background: var(--hover); color: var(--ink); }
.ui-as-rail__item[aria-current="page"] { background: var(--select); color: var(--ink); }
.ui-as-rail__dot { position: absolute; top: 7px; right: 7px; width: 6px; height: 6px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 0 2px var(--page); }
.ui-as-rail__line { flex: none; width: 18px; height: 1px; margin: 6px 0; background: var(--line); }
.ui-as-rail__spacer { flex: 1; }
.ui-as-rail .ui-as-rail__account > .ui-as-user { flex: none; justify-content: center; width: 34px; height: 34px; padding: 0; }
.ui-as-rail .ui-as-rail__account > .ui-as-user > svg, .ui-as-rail .ui-as-rail__account .ui-as-user__name { display: none; }
.ui-as-rail .ui-as-rail__account > .ui-as-user > :is(img, .ui-as-user__initials) { width: 24px; height: 24px; }
.ui-as-user-menu.ui-as-rail__account .ui-as-menu { width: 244px; }
/* The chats: the main area's left part – between the gray page and the white page in tone, a line on their right */
.ui-as-side__col {
  display: flex;
  flex: none;
  flex-direction: column;
  width: var(--side-w, 272px);
  min-height: 0;
  margin: var(--frame-gap) 0;
  padding: 10px 8px 8px 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius-panel) 0 0 var(--radius-panel);
  background: var(--side-tint);
}
.ui-as-app[data-rail] > .ui-as-main { border-left: 0; border-top-left-radius: 0; border-bottom-left-radius: 0; }
.ui-as-side__col > .ui-as-side__nav { margin-top: 12px; }
.ui-as-project-menu .ui-as-menu { min-width: 220px; }
`;
