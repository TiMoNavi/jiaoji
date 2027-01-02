"use client";

export const themeStyles = /* css */ `
/* Design tokens – same values as the affectUI library components */
.ui-as {
  --tray: #f4f4f4;
  --card: var(--aui-surface, #ffffff);
  /* Like the affectUI library: gray page, the main area is a rounded panel on it */
  --page: var(--aui-subtle, #f8f8f8);
  /* The double sidebar's chats: between the page and the panel */
  --side-tint: var(--aui-subtle, #fcfcfc);
  --panel: var(--aui-surface, #ffffff);
  --radius-panel: calc(var(--aui-radius-lg, 10px) + 2px);
  --frame-gap: 8px;
  /*
   * One head row for the whole shell: every screen's top bar, the work area's tabs and the header across the app are
   * this tall, and the corner icons (sidebar, work area) sit on its centerline. The heads start under the main panel's
   * top border (--as-head-edge, 0 in the flat layout), so the line is frame gap + edge + half the head from the top.
   */
  --as-head-h: 48px;
  --as-head-edge: 1px;
  /* Clean: hairlines drawn with shadows, text in stepped opacities of black, Inter in 400 and 500 */
  --line: var(--aui-border, rgba(0, 0, 0, 0.06));
  --line-soft: var(--aui-border, rgba(0, 0, 0, 0.04));
  --strong: var(--aui-ink, #000000);
  --ink: var(--aui-ink, rgba(0, 0, 0, 0.88));
  --text: var(--aui-muted, rgba(0, 0, 0, 0.61));
  --muted: var(--aui-muted, rgba(0, 0, 0, 0.45));
  --faint: var(--aui-placeholder, rgba(0, 0, 0, 0.27));
  --placeholder: var(--aui-placeholder, rgba(0, 0, 0, 0.27));
  --chip: var(--aui-subtle, rgba(0, 0, 0, 0.04));
  --chip-hover: rgba(0, 0, 0, 0.06);
  --hover: rgba(0, 0, 0, 0.03);
  --accent: var(--aui-info, #0070d6);
  --ui-as-focus: var(--aui-focus, rgba(0, 96, 226, 0.7));
  --button: var(--aui-primary, rgba(0, 0, 0, 0.88));
  --button-hover: rgba(0, 0, 0, 0.78);
  --accent-soft: rgba(0, 96, 226, 0.08);
  --shadow: 0 1px 1px -1px rgba(0, 0, 0, 0.1), 0 1px 2px 0 rgba(0, 0, 0, 0.05);
  /* A card: a 0.5px hairline and a soft drop; the frame around previews is a faint gray with the same hairline */
  --card-shadow: var(--aui-shadow-card, 0 0 0 0.5px var(--aui-border, rgba(0, 0, 0, 0.06)), 0 1px 1px -1px rgba(0, 0, 0, 0.1), 0 1px 2px 0 rgba(0, 0, 0, 0.05));
  --card-shadow-hover: 0 0 0 0.5px var(--aui-border-strong, rgba(0, 0, 0, 0.1)), 0 2px 6px -1px rgba(0, 0, 0, 0.08), 0 1px 2px 0 rgba(0, 0, 0, 0.05);
  --frame: rgba(0, 0, 0, 0.02);
  --line-strong: var(--aui-border-strong, rgba(0, 0, 0, 0.1));
  /* An edge you can drag, while the pointer is on it */
  --edge-active: var(--aui-border-strong, rgba(0, 0, 0, 0.14));
  --subtle: var(--aui-subtle, #fafafa);
  --disabled: #dcdcdc;
  --on-ink: #ffffff;
  --ink-hover: #3a3a3a;
  --select: rgba(0, 0, 0, 0.055);
  --toggle-off: #e2e2e2;
  --switch-on: #171717;
  --logo-bg: #ffffff;
  --ease: var(--aui-ease, cubic-bezier(0.22, 1, 0.36, 1));
  --font: var(--aui-font, "Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif);
}

/* Library components inside a screen are their clean versions – same scale and hairlines as the shell; approval
   actions stay at their natural width, at the end of the row */
.ui-as .ui-apc__foot .ui-apc__actions { flex: 0 0 auto; margin-left: auto; }

/* Dark mode: follows a .dark class or data-theme="dark" on any ancestor, e.g. <html>.
   Every screen draws from these tokens, and the library parts inside switch on their own. */
:where(.dark, [data-theme="dark"]) .ui-as {
  --tray: #1d1d20;
  --card: var(--aui-surface, #1b1b1e);
  --page: var(--aui-subtle, #0e0e10);
  --side-tint: var(--aui-subtle, #111113);
  --panel: var(--aui-surface, #141416);
  --line: var(--aui-border, rgba(255, 255, 255, 0.08));
  --line-soft: var(--aui-border, rgba(255, 255, 255, 0.05));
  --strong: var(--aui-ink, #ffffff);
  --ink: var(--aui-ink, rgba(255, 255, 255, 0.9));
  --text: var(--aui-muted, rgba(255, 255, 255, 0.62));
  --muted: var(--aui-muted, rgba(255, 255, 255, 0.45));
  --faint: var(--aui-placeholder, rgba(255, 255, 255, 0.28));
  --placeholder: var(--aui-placeholder, rgba(255, 255, 255, 0.28));
  --chip: var(--aui-subtle, rgba(255, 255, 255, 0.06));
  --chip-hover: rgba(255, 255, 255, 0.09);
  --hover: rgba(255, 255, 255, 0.05);
  --accent: var(--aui-info, #4fb0fe);
  --ui-as-focus: var(--aui-focus, rgba(77, 141, 255, 0.8));
  --button: var(--aui-primary, #f4f4f5);
  --button-hover: #ffffff;
  --accent-soft: color-mix(in srgb, var(--aui-blue, #4fb0fe) 16%, transparent);
  --shadow: 0 1px 2px rgba(0, 0, 0, 0.4);
  --card-shadow: var(--aui-shadow-card, 0 0 0 0.5px var(--aui-border, rgba(255, 255, 255, 0.1)), 0 1px 2px rgba(0, 0, 0, 0.4));
  --card-shadow-hover: 0 0 0 0.5px var(--aui-border-strong, rgba(255, 255, 255, 0.16)), 0 2px 6px rgba(0, 0, 0, 0.4);
  --frame: rgba(255, 255, 255, 0.03);
  --line-strong: var(--aui-border-strong, rgba(255, 255, 255, 0.14));
  --edge-active: var(--aui-border-strong, rgba(255, 255, 255, 0.18));
  --subtle: var(--aui-subtle, #18181b);
  --disabled: #3a3a3f;
  --on-ink: #111113;
  --ink-hover: #d4d4d8;
  --select: rgba(255, 255, 255, 0.08);
  --toggle-off: #3a3a3f;
  --switch-on: var(--aui-blue, #4fb0fe);
  --logo-bg: #2a2a2e;
  color-scheme: dark;
}

.ui-as, .ui-as *, .ui-as *::before, .ui-as *::after { box-sizing: border-box; }
.ui-as {
  font-family: var(--font);
  font-size: 13px;
  color: var(--text);
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}
:where(.ui-as) button {
  appearance: none;
  margin: 0;
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  color: inherit;
  cursor: pointer;
}
:where(.ui-as) svg { display: block; flex: none; }
/* The shell's ring at the lowest weight that still beats a host page's bare :focus-visible – any screen rule
   (.ui-x:focus-visible) wins by design, not by the order of the style tags */
.ui-as :where(:focus-visible) { outline: 2px solid var(--ui-as-focus); outline-offset: 2px; }
.ui-as textarea:focus-visible, .ui-as input:focus-visible { outline: none; }

/* App frame shared by all screens: sidebar on the gray page, main area as a rounded white panel */

.ui-as-app {
  /* The layout answers to the app's own width (container queries), not the window – see the end of this file */
  container: ui-as / inline-size;
  position: relative;
  display: grid;
  /* Sidebar · main area · work area on the right (0 when there is none or it's closed); widths come from the drag handles */
  --side-col: var(--side-w, 272px);
  --panel-col: 0px;
  grid-template-columns: var(--side-col) minmax(0, 1fr) var(--panel-col);
  height: 100%;
  min-height: 560px;
  background: var(--page);
  transition: grid-template-columns 420ms var(--ease);
}
.ui-as-app[data-panel="open"] { --panel-col: var(--panel-w, 360px); }
/* Dragging an edge: the columns follow the pointer at once */
.ui-as-app[data-resizing] { transition: none; cursor: col-resize; user-select: none; }
.ui-as-app[data-resizing] :is(.ui-as-main, .ui-as-side, .ui-as-panel) { transition: none; }
`;
