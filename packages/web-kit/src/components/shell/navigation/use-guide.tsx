"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { firstFocusable } from "../menus/focus";
import type { shellOptions } from "../state";

export function useGuide() {
  const [guide, setGuide] = useState<"closed" | "open" | "closing">("closed");
  const guideOpen = guide === "open";
  const setGuideOpen = (open: boolean) => {
    const at = document.activeElement;
    guideHadFocus.current = !!at && (at === document.body || !!guideInner.current?.contains(at));
    if (open) return setGuide("open");
    setGuide((g) => (g === "open" ? "closing" : g));
  };
  useEffect(() => {
    if (guide !== "closing") return;
    const t = window.setTimeout(() => setGuide("closed"), 420);
    return () => window.clearTimeout(t);
  }, [guide]);
  const guideInner = useRef<HTMLDivElement>(null);
  // The summary and the guide swap places – the focus moves with them, so the keyboard never drops to the page
  const guideHadFocus = useRef(false);
  useEffect(() => {
    const el = guideInner.current;
    if (!el) return;
    if (guide === "open" && guideHadFocus.current)
      firstFocusable(el)?.focus({ preventScroll: true });
    if (guide === "closed" && guideHadFocus.current)
      el.querySelector<HTMLElement>(".ui-as-steps")?.focus({ preventScroll: true });
    if (guide !== "closing") guideHadFocus.current = false;
  }, [guide]);
  return { guide, guideOpen, setGuideOpen, guideInner };
}

export function useGuideHeight(guideState: ReturnType<typeof useGuide>) {
  const { guideInner, guide } = guideState;
  const [guideHeight, setGuideHeight] = useState(0);
  const [closedHeight, setClosedHeight] = useState(0);
  // Read the content's height right when the state changes (not a frame later), so no step ever uses an old height;
  // the closed card's height is kept for the slot and for shrinking back
  useLayoutEffect(() => {
    const el = guideInner.current;
    if (!el) return;
    setGuideHeight(el.offsetHeight);
    if (guide === "closed") setClosedHeight(el.offsetHeight);
  }, [guide]);

  // The card's height follows its content, so opening, closing and folding groups all glide
  useLayoutEffect(() => {
    const el = guideInner.current;
    if (!el) return;
    const measure = () => setGuideHeight(el.offsetHeight);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { guideHeight, closedHeight };
}

export function useGuideProgress(options: ReturnType<typeof shellOptions>) {
  const { setup } = options;
  const [done, setDone] = useState(() =>
    setup.flatMap((g) => g.tasks.filter((t) => t.done).map((t) => t.id)),
  );
  const total = setup.reduce((n, g) => n + g.tasks.length, 0);
  const pct = total ? Math.round((done.length / total) * 100) : 0;
  return { done, setDone, total, pct };
}
