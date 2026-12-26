"use client";

import { type RefObject, useLayoutEffect, useState } from "react";

export function useWidth(ref: RefObject<HTMLElement | null>) {
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setW(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

/** The nearest ancestor that scrolls up and down – the panel's body */
const scrollerOf = (el: HTMLElement | null) => {
  for (let n = el?.parentElement; n; n = n.parentElement)
    if (/(auto|scroll)/.test(getComputedStyle(n).overflowY)) return n;
  return null;
};

/** Scrolls the panel just enough to show the element – never sideways */
export const revealY = (el: HTMLElement | null) => {
  const box = scrollerOf(el);
  if (!el || !box) return;
  const b = box.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  if (r.top < b.top + 4) box.scrollTop -= b.top + 4 - r.top;
  else if (r.bottom > b.bottom - 4) box.scrollTop += r.bottom - b.bottom + 4;
};
