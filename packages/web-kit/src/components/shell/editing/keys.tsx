"use client";

/* ---------- Toolbars: one Tab stop, ← → between the tools, a tip under each ---------- */
const mac =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

export const MOD = mac ? "⌘" : "Ctrl+";

export const SHIFT = mac ? "⇧" : "Shift+";

/** A tool keeps the focus where you work – the sheet or the page – when it's clicked */
export const keep = (e: { preventDefault: () => void }) => e.preventDefault();

/** The tools of a toolbar that are on screen – not the items of a menu that's open from it */
export const toolsOf = (bar: HTMLElement) =>
  [...bar.querySelectorAll<HTMLElement>("[data-tool]")].filter(
    (el) => !el.closest(".ui-as-popover") && el.getClientRects().length > 0,
  );
