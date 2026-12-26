"use client";

export const sidebarStyles = /* css */ `
/* ---------- Sidebar ---------- */

.ui-as-side {
  display: flex;
  flex-direction: column;
  width: var(--side-w, 272px);
  min-height: 0;
  padding: 10px 8px 8px 10px;
  transition: opacity 260ms ease, translate 420ms var(--ease), visibility 0s;
}
/* The rail: the sidebar keeps its layout and is only cut to the icons – every row stays where it was,
   at its height, with its own fill. Words go; each row names itself on hover */
.ui-as-app[data-collapsed] { --side-col: 48px; }
.ui-as-app[data-collapsed] > .ui-as-side { width: 100%; overflow: hidden; }
.ui-as-app[data-collapsed] > .ui-as-side > * { flex-shrink: 0; width: calc(var(--side-w, 272px) - 20px); }
.ui-as-app[data-collapsed] :is(.ui-as-side__name, .ui-as-side__workspace > svg, .ui-as-side__text, .ui-as-side__count, .ui-as-user__name, .ui-as-user > svg, .ui-as-side__search > span, .ui-as-side__search > kbd) { display: none; }
.ui-as-app[data-collapsed] :is(.ui-as-side__item, .ui-as-side__search, .ui-as-side__workspace, .ui-as-user-menu > .ui-as-user) { flex: none; width: fit-content; }
.ui-as-app[data-collapsed] .ui-as-side__search { padding-right: 8px; }
/* Group titles keep their room; a short hairline stands in for the words */
.ui-as-app[data-collapsed] .ui-as-side__label { color: transparent; white-space: nowrap; overflow: hidden; background: linear-gradient(var(--line-strong), var(--line-strong)) 0 50% / 28px 0.5px no-repeat; }
.ui-as-app[data-collapsed] .ui-as-side__empty { visibility: hidden; }
.ui-as-app[data-collapsed] .ui-as-side__foot > :not(.ui-as-user-menu) { display: none; }
/* The toggle lies over the workspace logo and takes its place while the pointer is on the sidebar; a settings sidebar drops its way back and shows the toggle */
.ui-as-app[data-collapsed] :is(.ui-as-side__head, .ui-as-bar--side) { position: relative; }
.ui-as-app[data-collapsed] .ui-as-side__tools,
.ui-as-app[data-collapsed] > .ui-as-bar--side > .ui-as-icon-btn { position: absolute; top: 0; left: 0; opacity: 0; transition: opacity 140ms ease; }
.ui-as-app[data-collapsed] > .ui-as-bar--side > .ui-as-icon-btn { top: 10px; left: 10px; margin: 0; }
.ui-as-app[data-collapsed] :is(.ui-as-side__tools, .ui-as-bar--side) .ui-as-icon-btn { width: 30px; }
/* Hover and keyboard focus are read on the sidebar, its head and the bar themselves – never by a :has() on the app,
   which Chrome re-checks on every change anywhere in it and then restyles the whole app (every keystroke in a chat).
   Pointing at the sidebar under a header bar sets data-hot on that bar (see the aside's pointer handlers) */
.ui-as-app[data-collapsed] > .ui-as-side:hover .ui-as-side__tools,
.ui-as-app[data-collapsed] .ui-as-side__head:has(:focus-visible) .ui-as-side__tools,
.ui-as-app[data-collapsed] > .ui-as-bar--side:is(:hover, [data-hot], :has(:focus-visible)) > .ui-as-icon-btn,
.ui-as-app[data-collapsed] :is(.ui-as-side__head, .ui-as-bar--side):has(> .ui-as-side__back) :is(.ui-as-side__tools, .ui-as-icon-btn) { opacity: 1; }
.ui-as-app[data-collapsed] > .ui-as-side:hover .ui-as-side__logo,
.ui-as-app[data-collapsed] .ui-as-side__head:has(:focus-visible) .ui-as-side__logo,
.ui-as-app[data-collapsed] > .ui-as-bar--side:is(:hover, [data-hot], :has(:focus-visible)) .ui-as-side__logo { opacity: 0; }
.ui-as-app[data-collapsed] .ui-as-side__logo { transition: opacity 140ms ease; }
.ui-as-app[data-collapsed] .ui-as-side__back { visibility: hidden; }

/* The icon to bring the sidebar back, in the top left corner of the main area */
.ui-as-side-open {
  position: fixed;
  z-index: 20;
  /* On the head row's centerline – the button is 28px tall */
  top: calc(var(--frame-gap) + var(--as-head-edge) + (var(--as-head-h) - 28px) / 2);
  left: calc(var(--frame-gap) + 9px);
  visibility: hidden;
  opacity: 0;
  transition: opacity 200ms ease, visibility 0s 200ms;
}


.ui-as-side__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 28px;
}
/* The workspace's name takes what the tools leave and shortens with … – the full name on hover */
.ui-as-side__head { gap: 4px; }
.ui-as-side__head > .ui-as-anchor { display: flex; min-width: 0; }
.ui-as-side__workspace {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
  text-align: left;
  height: 30px;
  padding: 0 6px;
  border-radius: calc(var(--aui-radius-sm, 5px) + 3px);
  font-size: 14px;
  font-weight: 500;
  color: var(--ink);
}
.ui-as-side__workspace svg { color: var(--faint); }
.ui-as-side__name { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.ui-as-side__tools { flex: none; }
.ui-as-side__workspace:hover { background: var(--hover); }
/* Settings sidebar: "‹ Settings" in place of the workspace */
.ui-as-side__back { display: flex; align-items: center; gap: 6px; min-width: 0; height: 30px; padding: 0 8px 0 4px; border-radius: calc(var(--aui-radius-sm, 5px) + 3px); font-size: 14px; font-weight: 500; color: var(--strong); }
.ui-as-side__back svg { color: var(--muted); transition: translate 200ms var(--ease); }
.ui-as-side__back:hover { background: var(--hover); }
.ui-as-side__back:hover svg { translate: -2px 0; }
.ui-as-user-menu { display: flex; }
.ui-as-user-menu > .ui-as-user { flex: 1; min-width: 0; }
.ui-as-user-menu .ui-as-menu { width: 100%; }
/* The account menu's head: picture, name and email */
.ui-as-account { display: flex; align-items: center; gap: 10px; padding: 8px 10px 10px; margin-bottom: 4px; border-bottom: 1px solid var(--line); }
.ui-as-account img, .ui-as-account .ui-as-user__initials { flex: none; width: 30px; height: 30px; border-radius: 50%; font-size: 11px; }
.ui-as-account__text { display: grid; min-width: 0; }
.ui-as-account__text b { overflow: hidden; font-size: 13px; font-weight: 500; line-height: 18px; white-space: nowrap; text-overflow: ellipsis; color: var(--ink); }
.ui-as-account__text small { overflow: hidden; font-size: 12px; line-height: 16px; white-space: nowrap; text-overflow: ellipsis; color: var(--muted); }
/* The workspace menu runs as wide as the sidebar */
.ui-as-ws-menu .ui-as-menu { width: 240px; }
/* Workspace logo on a white tile with a small, tight shadow below */
.ui-as-side__logo {
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  margin-right: 1px;
  border-radius: 5px;
  background: var(--logo-bg);
  box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.08), 0 1px 1px rgba(0, 0, 0, 0.12);
}
.ui-as-side__logo svg { width: 11px; height: auto; }
.ui-as-side__tools { display: flex; gap: 2px; }

.ui-as-icon-btn {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: calc(var(--aui-radius-sm, 5px) + 3px);
  color: var(--muted);
  transition: background-color 140ms ease, color 140ms ease;
}
.ui-as-icon-btn:hover { background: var(--hover); color: var(--ink); }

.ui-as-side__nav {
  display: flex;
  flex: 0 1 auto;
  flex-direction: column;
  min-height: 0;
  margin-top: 12px;
  /* A long list scrolls under the head, the cards at the bottom stay */
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: none;
}
.ui-as-side__nav::-webkit-scrollbar { display: none; }
/* Rows keep their height – the list scrolls instead of squeezing them */
.ui-as-side__nav > *, .ui-as-side__nav .ui-as-side__group > * { flex-shrink: 0; }
.ui-as-side__foot { flex: none; }

/* Chats: no icon – loose ones start at the rows' left edge, the ones in a folder line up with its name;
   ⋯ and the pin show on hover */
.ui-as-side { position: relative; }
.ui-as-chats, .ui-as-chat-pinned { margin-top: 6px; }
.ui-as-chats-skel .ui-as-side__label { display: flex; align-items: center; height: 16px; }
.ui-as-chat-folder-row { position: relative; display: flex; flex: none; }
.ui-as-chat-folder-row:is(:hover, :has(:focus-visible), [data-menu]) > .ui-as-chat-folder { padding-right: 56px; background: var(--hover); color: var(--ink); }
.ui-as-chat-folder-row:is(:hover, :has(:focus-visible), [data-menu]) .ui-as-chat-row__tools { opacity: 1; }
.ui-as-chat-folder__rename { padding-left: 29px; }
.ui-as-chat-folder-row[draggable="true"] { cursor: grab; }
.ui-as-chat-folder > .ui-as-side__text { flex: 0 1 auto; }
.ui-as-chat-folder__arrow { display: grid; flex: none; place-items: center; margin-left: -4px; color: var(--faint); opacity: 0; transition: opacity 120ms ease, transform 200ms var(--ease); }
.ui-as-chat-folder[aria-expanded="true"] .ui-as-chat-folder__arrow { transform: rotate(90deg); }
.ui-as-chat-folder-row:is(:hover, :has(:focus-visible)) .ui-as-chat-folder__arrow { opacity: 1; }
.ui-as-chat-folder-row[data-dragging] { opacity: 0.4; }
.ui-as-chat-folder-row[data-drop]::after { content: ""; position: absolute; left: 6px; right: 6px; height: 2px; border-radius: 1px; background: var(--accent); pointer-events: none; }
.ui-as-chat-folder-row[data-drop="before"]::after { top: -1px; }
.ui-as-chat-folder-row[data-drop="after"]::after { bottom: -1px; }
.ui-as-chat-row { position: relative; display: flex; flex: none; }
.ui-as-chat-row > .ui-as-chat-row__link { padding-left: 6px; }
.ui-as-chat-row[data-indent] > .ui-as-chat-row__link { padding-left: 30px; }
.ui-as-chat-folder__chats { display: flex; flex-direction: column; }
.ui-as-chat-folder__empty { padding-left: 30px; }
/* A chat dragged over a folder: the folder lights up */
.ui-as-chat-folder[data-drop] { background: var(--hover); box-shadow: inset 0 0 0 1px var(--accent); color: var(--ink); }
.ui-as-chat-row__link .ui-as-side__text { flex: 1; }
.ui-as-chat-row:is(:hover, :has(:focus-visible), [data-menu]) .ui-as-chat-row__link { padding-right: 56px; background: var(--hover); color: var(--ink); }
/* The open chat: only the soft hover fill behind it, no heavier type */
.ui-as-chat-row > .ui-as-chat-row__link[aria-current="page"] { background: var(--hover); font-weight: 400; color: var(--ink); }
.ui-as-chat-row__dot { flex: none; width: 6px; height: 6px; margin-left: 6px; border-radius: 50%; background: var(--accent); }
.ui-as-chat-row__tools { position: absolute; top: 3px; right: 4px; display: flex; gap: 2px; opacity: 0; transition: opacity 120ms ease; }
.ui-as-chat-row:is(:hover, :has(:focus-visible), [data-menu]) .ui-as-chat-row__tools { opacity: 1; }
.ui-as-chat-row__tool { display: grid; place-items: center; width: 24px; height: 24px; border-radius: calc(var(--aui-radius-sm, 5px) + 1px); color: var(--muted); transition: background-color 120ms ease, color 120ms ease; }
.ui-as-chat-row__tool:hover, .ui-as-chat-row__tool[aria-expanded="true"] { background: var(--chip); color: var(--ink); }
.ui-as-chat-row__rename { width: 100%; height: 30px; padding: 0 8px 0 5px; border: 0; border-radius: calc(var(--aui-radius-sm, 5px) + 3px); outline: 0; background: var(--card); box-shadow: inset 0 0 0 1px var(--line-strong); font: inherit; font-size: 13px; color: var(--ink); }
/* Dragging: the row fades, a line shows where it lands */
.ui-as-chat-row[data-indent] .ui-as-chat-row__rename { padding-left: 29px; }
.ui-as-chat-row[draggable="true"] { cursor: grab; }
.ui-as-chat-row[data-dragging] { opacity: 0.4; }
.ui-as-chat-row[data-drop]::after { content: ""; position: absolute; left: 6px; right: 6px; height: 2px; border-radius: 1px; background: var(--accent); pointer-events: none; }
.ui-as-chat-row[data-drop="before"]::after { top: -1px; }
.ui-as-chat-row[data-drop="after"]::after { bottom: -1px; }
.ui-as-chat-menu { position: absolute; z-index: 30; width: 232px; animation: ui-as-popover-up 160ms var(--ease) both; }
.ui-as-chat-menu .ui-as-menu__subpanel { min-width: 180px; }
/* The rail has no room for names */
.ui-as-app[data-collapsed] :is(.ui-as-chats, .ui-as-chat-folder__chats, .ui-as-chat-row, .ui-as-chat-row__tools) { display: none; }
.ui-as-app[data-collapsed] .ui-as-chat-pinned:not(:has(.ui-as-chat-folder)) { display: none; }
.ui-as-app[data-collapsed] .ui-as-chat-folder__arrow { display: none; }`;
