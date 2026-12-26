"use client";

export const motionStyles = /* css */ `
/* Shared motion: content that changes (tabs, filters, new messages) rises in; --i staggers a list */
.ui-as-rise { animation: ui-as-rise 420ms var(--ease) both; animation-delay: calc(var(--i, 0) * 35ms); }
/* The rise makes each row a layer of its own – a row with an open menu lifts above the rows after it */
.ui-as-rise:has(.ui-as-popover) { position: relative; z-index: 10; }
@keyframes ui-as-rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@keyframes ui-as-pop { from { opacity: 0; transform: scale(0.6); } to { opacity: 1; transform: none; } }
@keyframes ui-as-toast {
  0% { opacity: 0; transform: translateY(12px) scale(0.96); }
  12%, 85% { opacity: 1; transform: none; }
  100% { opacity: 0; transform: translateY(6px); }
}
@media (prefers-reduced-motion: reduce) {
  /* One 1ms run – a looping pulse (a live dot, a listening mic) doesn't turn into a flicker */
  .ui-as *, .ui-as *::before, .ui-as *::after { animation-duration: 1ms !important; animation-iteration-count: 1 !important; transition-duration: 1ms !important; scroll-behavior: auto !important; }
}
/* Rows in scrolling lists and menus: the focus ring sits inside the row, so the list's edge doesn't cut it off */
.ui-as :is(.ui-as-side__nav, .ui-as-menu, .ui-as-panel__body) :is(button, [href], [tabindex]):focus-visible { outline-offset: -2px; }
/* Keyboard focus on a menu item shows like the pointer's hover */
.ui-as-menu__item:focus-visible { background: var(--hover); color: var(--ink); }

/* Touch screens: no hover – the row tools stay in view (just ⋯; pinning is in its menu), and targets grow to a finger's size */
@media (hover: none) {
  .ui-as-chat-row__tools, .ui-as-chat-folder-row .ui-as-chat-row__tools { opacity: 1; }
  .ui-as-chat-row__pin { display: none; }
  .ui-as-chat-row .ui-as-chat-row__link, .ui-as-chat-folder-row > .ui-as-chat-folder { padding-right: 34px; }
  .ui-as-chat-row:is(:hover, :has(:focus-visible), [data-menu]) .ui-as-chat-row__link,
  .ui-as-chat-folder-row:is(:hover, :has(:focus-visible), [data-menu]) > .ui-as-chat-folder { padding-right: 34px; }
  .ui-as-chat-row__tool { color: var(--faint); }
}
@media (pointer: coarse) {
  /* Rows grow to a finger's height; small icon buttons keep their look and get an invisible ring that takes the tap */
  .ui-as-side__item, .ui-as-side__search, .ui-as-side__workspace, .ui-as-side__back, .ui-as-chat-row__rename { height: 36px; }
  .ui-as-chat-row__tools { top: 6px; }
  .ui-as-user { height: 40px; }
  .ui-as-menu__item { min-height: 40px; }
  :is(.ui-as-chat-row__tool, .ui-as-news__close, .ui-as-tool, .ui-asw__more, .ui-as-bar__pick) { position: relative; }
  .ui-as-icon-btn:not(.ui-as-side-open, .ui-as-panel-open) { position: relative; }
  :is(.ui-as-icon-btn, .ui-as-chat-row__tool, .ui-as-tool, .ui-as-view__btn, .ui-as-tabs__tab, .ui-asw__more)::after { content: ""; position: absolute; inset: -4px; }
  .ui-as-news__close::after { content: ""; position: absolute; inset: -7px; }
}

/* Empty state in a dashed drop area */

/* The library's Empty State, Skeleton and Spinner in the shell's own colors */
.ui-as .ui-as-empty {
  --ui-estc-title: var(--strong);
  --ui-estc-text: var(--muted);
  --ui-estc-icon: var(--muted);
  --ui-estc-tile: var(--chip);
  --ui-estc-frame: var(--frame);
  --ui-estc-line: var(--line);
}
/* div. – above the item (which has no margin), below a screen's own rule (e.g. margin-top: 0 in a grid) */
div.ui-as-empty { margin-top: 16px; }
div.ui-as-empty:where([data-bare]) { margin-top: 0; }
.ui-as .ui-as-skel { --ui-sklc-fill: var(--chip-hover); }
.ui-as-art-skel { display: flex; flex-direction: column; gap: 20px; padding: 14px 16px; }
.ui-as-art-skel__head { display: flex; align-items: center; gap: 10px; }
.ui-as-art-skel__name { display: flex; flex-direction: column; gap: 6px; }
.ui-as-art-skel__body { display: flex; flex-direction: column; gap: 12px; }
.ui-as-art-skel__gap { height: 4px; }

/* Glass Folder from the library at icon size; hovering the whole card or row opens it like hovering the folder itself */
.ui-as-folder-card__icon, .ui-as-folder-head__icon {
  position: relative;
  flex: none;
  width: 30px;
  height: 25px;
}
.ui-as-folder-card__icon .ui-fd, .ui-as-folder-head__icon .ui-fd {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 75px;
  translate: -50% -50%;
}
:is(.ui-as-folder-card, .ui-as-folder-head):hover .ui-fd-icon { transform: translate(-50%, -48%) scale(1.03); }
:is(.ui-as-folder-card, .ui-as-folder-head):hover .ui-fd-doc--left { transform: translate(32px, 70px) rotate(9deg); }
:is(.ui-as-folder-card, .ui-as-folder-head):hover .ui-fd-doc--right { transform: translate(286px, 76px) rotate(5deg); }
:is(.ui-as-folder-card, .ui-as-folder-head):hover .ui-fd-doc--middle { transform: translate(166px, 52px) rotate(-7deg); }
:is(.ui-as-folder-card, .ui-as-folder-head):hover .ui-fd-front {
  top: 24.8%;
  border-radius: 3cqw 3cqw 6.333cqw 6.333cqw;
  transform: translateZ(2.33cqw) rotateX(-9deg);
}

.ui-as-meta { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; line-height: 16px; color: var(--muted); }
.ui-as-meta svg { color: var(--faint); }
.ui-as-toast > svg { flex: none; }
.ui-as-toast__text { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }


/* File card – used for templates and for the files inside a folder */
.ui-as-template { display: grid; grid-template-columns: minmax(0, 1fr); width: 239px; text-align: left; }
.ui-as-template__preview {
  display: block;
  height: 152px;
  padding: 3px;
  border-radius: calc(var(--aui-radius-lg, 10px) + 2px);
  background: var(--frame);
  box-shadow: inset 0 0 0 0.5px var(--line);
  transition: box-shadow 160ms ease;
}
.ui-as-template__preview .ui-as-doc { box-shadow: var(--card-shadow); }
.ui-as-template:hover .ui-as-template__preview { box-shadow: inset 0 0 0 0.5px var(--line-strong); }
/* One line at every width – the full name on hover */
.ui-as-template__name { margin-top: 8px; overflow: hidden; font-size: 13px; line-height: 20px; font-weight: 500; color: var(--strong); white-space: nowrap; text-overflow: ellipsis; }
.ui-as-template .ui-as-meta { margin-top: 0; }

/* File illustration: a small white page with hairline rows, a colored type tag over its lower left corner */
.ui-as-doc {
  --doc-tag: var(--aui-blue, #4fb0fe);
  --doc-tag-shade: 30, 64, 175;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  border-radius: var(--aui-radius-lg, 10px);
  background: var(--card);
}
.ui-as-doc[data-color="rose"] { --doc-tag: var(--aui-red, #f04438); --doc-tag-shade: 159, 18, 57; }
.ui-as-doc[data-color="emerald"] { --doc-tag: var(--aui-teal, #13b3a0); --doc-tag-shade: 6, 95, 70; }
/* Moved right by what the tag adds on the left, so the drawing sits in the middle */
.ui-as-doc__art { position: relative; display: block; width: 52px; translate: 4px 0; }

/* The page: white with a hairline ring and a soft shadow; the top right corner is cut (rounded where cuts aren't supported) */
.ui-as-doc__page {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: 10px;
  /* The lower room the closing stroke had stays, so the page keeps its height */
  padding: 10px 10px 22px;
  border-radius: 5px 9px 5px 5px;
  corner-top-right-shape: bevel;
  background: var(--card);
  box-shadow: 0 0 0 1px var(--line-strong), 0 4px 8px -2px rgba(0, 0, 0, 0.065), 0 2px 3px -2px rgba(0, 0, 0, 0.065);
  transition: transform 420ms var(--ease);
}
.ui-as-doc__rows { display: flex; flex-direction: column; gap: 5px; }
.ui-as-doc__row { display: flex; gap: 3px; }
.ui-as-doc__row i { display: block; height: 2px; border-radius: 1px; background: color-mix(in srgb, var(--ink) 10%, transparent); }
/* A spreadsheet's first row is its header */
.ui-as-doc__page[data-type="XLS"] .ui-as-doc__row:first-child i { background: color-mix(in srgb, var(--ink) 22%, transparent); }
.ui-as-doc__image { display: block; height: 14px; border-radius: 2px; background: color-mix(in srgb, var(--ink) 6%, transparent); }
/* The type tag overlaps the page's lower left corner; the box is trimmed to the capitals, so they sit in its
   exact middle (a slightly deeper top padding stands in where trimming isn't supported) */
.ui-as-doc__type {
  position: absolute;
  left: -8px;
  bottom: 11px;
  z-index: 2;
  display: block;
  padding: 3.5px 4px 2.5px;
  border-radius: 3px;
  background: var(--doc-tag);
  box-shadow: 0 4px 8px -3px rgba(var(--doc-tag-shade), 0.3);
  font-size: 9px;
  line-height: 1;
  font-weight: 600;
  letter-spacing: 0.03em;
  color: #fff;
  transition: transform 420ms var(--ease);
}
@supports (text-box: trim-both cap alphabetic) {
  .ui-as-doc__type { padding: 3.5px 4px; text-box: trim-both cap alphabetic; }
}
.ui-as-template:hover .ui-as-doc__page { transform: translateY(-2px); }
.ui-as-template:hover .ui-as-doc__type { transform: translate(-1px, -3px); }

/* Workspace initial and user initials */
.ui-as-side__logo { font-size: 10.5px; font-weight: 500; color: var(--ink); }
.ui-as-user__initials {
  display: grid;
  place-items: center;
  width: 21px;
  height: 21px;
  border-radius: 50%;
  background: var(--accent-soft);
  font-size: 9.5px;
  font-weight: 500;
  color: var(--accent);
}

/* Scrim behind the drawer – only used on narrow screens */
.ui-as-scrim { display: none; }
`;
