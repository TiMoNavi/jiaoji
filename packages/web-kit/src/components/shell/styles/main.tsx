"use client";

export const mainStyles = /* css */ `
/* ---------- Main ---------- */

/* Main area as a rounded panel, like the affectUI library */
.ui-as-main {
  /* Screens reflow their content by the width of this panel */
  container: ui-as-main / inline-size;
  position: relative;
  min-width: 0;
  margin: var(--frame-gap) var(--frame-gap) var(--frame-gap) 0;
  overflow-y: auto;
  /* No rubber-band bounce at the ends – sticky headers stay put */
  overscroll-behavior: none;
  transition: margin-left 420ms var(--ease);
  border: 1px solid var(--line);
  border-radius: var(--radius-panel);
  background: var(--panel);
}


/* Shared page parts: headings, toolbars, tabs, search, empty states – affectUI tokens */

.ui-as-page {
  padding: 46px 32px 56px;
}
.ui-as-page-title {
  margin: 0;
  font-size: 24px;
  line-height: 32px;
  font-weight: 500;
  letter-spacing: -0.24px;
  color: var(--strong);
}
.ui-as-page-sub {
  margin: 4px 0 0;
  font-size: 13px;
  line-height: 20px;
  color: var(--text);
}
.ui-as-page-sub a { color: var(--text); text-decoration: underline; text-decoration-color: var(--line-strong); text-underline-offset: 3px; }
.ui-as-page-sub a:hover { color: var(--ink); text-decoration-color: currentColor; }

.ui-as-section-head { margin-top: 36px; }
/* Without tabs the tools sit on the same line as the title */
.ui-as-section-head[data-inline] { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.ui-as-section-head[data-inline] .ui-as-toolbar { margin-top: 0; }
/* A section's title: a small uppercase label */
.ui-as-section-head__title {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: 11px;
  line-height: 16px;
  font-weight: 500;
  letter-spacing: 0.5px;
  text-transform: uppercase;
  color: var(--muted);
}
.ui-as-section-head__count { font-variant-numeric: tabular-nums; color: var(--faint); }
.ui-as-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-top: 12px;
}
.ui-as-toolbar__left, .ui-as-toolbar__right { display: flex; align-items: center; gap: 6px; }

/* Tabs: small outlined buttons, the active one gets a soft gray fill */
.ui-as-tabs { position: relative; display: flex; gap: 8px; }
/* The gray pill glides under the active tab */
.ui-as-tabs__pill {
  position: absolute;
  top: 0;
  left: 0;
  height: 28px;
  border-radius: calc(var(--aui-radius, 7px) - 1px);
  background: var(--select);
  transition: transform 340ms var(--ease), width 340ms var(--ease);
}
.ui-as-tabs__tab {
  position: relative;
  height: 28px;
  padding: 0 10px;
  border-radius: calc(var(--aui-radius, 7px) - 1px);
  font-size: 13px;
  color: var(--text);
  box-shadow: inset 0 0 0 0.5px var(--line);
  transition: background-color 140ms ease, color 140ms ease;
}
.ui-as-tabs__tab:hover { color: var(--ink); }
.ui-as-tabs__tab[aria-selected="true"] { color: var(--ink); }

/* Small outlined tools */
.ui-as-tool {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 28px;
  height: 28px;
  border-radius: calc(var(--aui-radius, 7px) - 1px);
  background: var(--card);
  box-shadow: var(--card-shadow);
  color: var(--text);
  transition: box-shadow 140ms ease, color 140ms ease;
}
.ui-as-tool svg { color: var(--muted); }
.ui-as-tool:hover { box-shadow: var(--card-shadow-hover); color: var(--ink); }
.ui-as-tool--label { padding: 0 10px; font-size: 13px; }

.ui-as-view {
  position: relative;
  display: flex;
  gap: 2px;
  height: 28px;
  padding: 2px;
  border-radius: calc(var(--aui-radius, 7px) - 1px);
  background: var(--chip);
}
.ui-as-view__btn {
  display: grid;
  place-items: center;
  width: 28px;
  border-radius: calc(var(--aui-radius, 7px) - 3px);
  color: var(--faint);
}
.ui-as-view__btn:hover { color: var(--ink); }
.ui-as-view__btn { position: relative; transition: color 160ms ease; }
.ui-as-view__btn[aria-checked="true"] { color: var(--ink); }
/* White pill that slides between grid and list */
.ui-as-view__pill {
  position: absolute;
  top: 2px;
  bottom: 2px;
  left: 2px;
  width: 28px;
  border-radius: calc(var(--aui-radius, 7px) - 3px);
  background: var(--card);
  box-shadow: var(--card-shadow);
  transition: transform 320ms var(--ease);
}
.ui-as-view[data-view="list"] .ui-as-view__pill { transform: translateX(30px); }

/* Search in a toolbar: the library's Text Field at the toolbar's width */
.ui-as-search { display: block; min-width: 0; }

/* Sort: the arrows turn half a circle for Z–A */
.ui-as-sort svg { transition: transform 360ms var(--ease); }
.ui-as-sort[data-dir="desc"] svg { transform: rotate(180deg); }
.ui-as-tool[data-active] { box-shadow: var(--card-shadow-hover); color: var(--ink); }
.ui-as-tool__count {
  display: grid;
  place-items: center;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--ink);
  font-size: 11px;
  font-weight: 500;
  color: var(--on-ink);
  animation: ui-as-pop 220ms var(--ease);
}

/* Popovers: attached to their trigger, they fade and scale in from that side */
.ui-as-anchor { position: relative; display: inline-flex; }
/* The Filter Menu at its own size – 13px rows like every other menu, no shrinking */
.ui-as-popover--filter .ui-fmc { width: 300px; }
.ui-as-popover--filter .ui-fmc__title { font-size: 13px; line-height: 20px; }

.ui-as-menu {
  min-width: 168px;
  padding: 4px;
  border-radius: calc(var(--aui-radius-lg, 10px) + 2px);
  background: var(--aui-overlay, var(--card));
  box-shadow: var(--aui-shadow-popover, 0 0 0 0.5px var(--line-strong), 0 12px 32px -8px rgba(0, 0, 0, 0.16));
}
.ui-as-menu__title { display: block; padding: 6px 10px 4px; font-size: 12px; font-weight: 500; color: var(--faint); }
.ui-as-menu__list { display: grid; gap: 1px; }
.ui-as-menu__item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  min-height: 32px;
  padding: 0 10px;
  border-radius: calc(var(--aui-radius-sm, 5px) + 3px);
  font-size: 13px;
  color: var(--text);
  text-align: left;
  white-space: nowrap;
  transition: background-color 120ms ease, color 120ms ease;
}
.ui-as-menu__item[data-rich] { min-height: 44px; padding: 6px 10px; }
.ui-as-menu__item > svg { flex: none; color: var(--muted); }
.ui-as-menu__logo { display: grid; flex: none; place-items: center; width: 16px; height: 16px; }
.ui-as-menu__logo > svg { width: 14px; height: 14px; }
/* A flag: a small rounded rectangle with a hairline, so white stripes don't melt into the menu */
.ui-as-flag, .ui-as-menu__logo > .ui-as-flag { flex: none; width: 16px; height: 11px; overflow: hidden; border-radius: 2.5px; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.14); }
/* In the library's Dropdown Menu, whose logo slot draws marks square: a flag keeps its 16 × 11 */
.ui-dmc__icon[data-logo] > svg.ui-as-flag { width: 16px; height: 11px; }
.ui-as-menu__item > svg:last-child:not(:first-child) { margin-left: auto; color: var(--ink); }
.ui-as-menu__label { display: grid; flex: 1; gap: 1px; min-width: 0; }
.ui-as-menu__label small { font-size: 12px; line-height: 16px; color: var(--faint); }
/* Long names in menus stay on one line – the full name on hover */
.ui-as-menu__text, .ui-as-menu__label small { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.ui-as-menu__item > svg { flex: none; }
.ui-as-menu__empty { display: block; padding: 6px 8px; font-size: 13px; color: var(--faint); }
.ui-as-menu__item:hover { background: var(--hover); color: var(--ink); }
.ui-as-menu__item[aria-checked="true"] { color: var(--ink); font-weight: 500; }
.ui-as-menu__item[aria-checked="true"] small { font-weight: 400; }
.ui-as-menu__item[data-danger] { color: var(--aui-red, #f04438); }
/* Shortcuts, dividers and menus that open to the side */
.ui-as-menu__kbd { flex: none; margin-left: auto; padding-left: 16px; font: inherit; font-size: 12px; letter-spacing: 0.04em; color: var(--faint); }
.ui-as-menu__item > .ui-as-menu__kbd + svg { margin-left: 8px; }
.ui-as-menu__sep { display: block; height: 1px; margin: 4px 6px; background: var(--line); }
.ui-as-menu__sub { position: relative; display: block; }
.ui-as-menu__item > svg:last-child:not(:first-child):is(.ui-as-menu__sub svg) { color: var(--faint); }
.ui-as-menu__subpanel {
  position: absolute;
  z-index: 1;
  top: -4px;
  left: calc(100% + 4px);
  visibility: hidden;
  opacity: 0;
  transition: opacity 120ms ease, visibility 0s 120ms;
}
/* A bridge over the gap, so moving the pointer across doesn't close it */
.ui-as-menu__subpanel::before { content: ""; position: absolute; top: 0; bottom: 0; left: -8px; width: 8px; }
.ui-as-menu__sub:is(:hover, :focus-within, [data-open]) > .ui-as-menu__subpanel { visibility: visible; opacity: 1; transition: opacity 120ms ease; }
.ui-as-menu__sub:is(:hover, :focus-within, [data-open]) > .ui-as-menu__item { background: var(--hover); color: var(--ink); }
.ui-as-menu__item[data-danger] > svg { color: var(--aui-red, #f04438); }

.ui-as-toast {
  max-width: calc(100% - 32px);
  position: absolute;
  z-index: 40;
  left: 50%;
  bottom: 20px;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 14px 0 12px;
  border-radius: 999px;
  background: var(--ink);
  font-size: 13px;
  color: var(--on-ink);
  box-shadow: 0 10px 24px -8px rgba(0, 0, 0, 0.35);
  translate: -50% 0;
  animation: ui-as-toast 2200ms var(--ease) both;
}
`;
