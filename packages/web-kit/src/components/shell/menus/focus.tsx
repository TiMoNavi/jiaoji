"use client";

/** The first control inside an element that is shown and reachable by Tab */
export const firstFocusable = (root: Element) =>
  [
    ...root.querySelectorAll<HTMLElement>("button, [href], input, select, textarea, [tabindex]"),
  ].find(
    (el) =>
      el.tabIndex >= 0 &&
      !(el as HTMLButtonElement).disabled &&
      el.getClientRects().length > 0 &&
      getComputedStyle(el).visibility !== "hidden",
  );

/** After a pick the menu is gone – its trigger takes the focus back, unless the pick moved it somewhere (e.g. a rename field) */
export const refocus = (trigger: HTMLElement | null | undefined) =>
  window.setTimeout(() => {
    const at = document.activeElement;
    if (trigger?.isConnected && (!at || at === document.body))
      trigger.focus({ preventScroll: true });
  });
