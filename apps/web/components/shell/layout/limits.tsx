"use client";

/** Up to this width (of the app itself, not the window) the sidebar becomes a drawer */
export const NARROW = 900;

/** Up to this app width the work area keeps the sizes it was given; on wider screens they grow in proportion */
export const PANE_BASE = 1440;

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** The first character as people see it – a whole emoji or accented letter, never half of one */
export const firstChar = (text: string) => {
  const t = text.trim();
  if (!t) return "";
  const Segmenter = (
    Intl as unknown as {
      Segmenter?: new () => { segment: (s: string) => Iterable<{ segment: string }> };
    }
  ).Segmenter;
  if (Segmenter) for (const part of new Segmenter().segment(t)) return part.segment;
  return Array.from(t)[0];
};

/** Counts in the sidebar stay short: 999+ */
export const shortCount = (n: number) =>
  !Number.isFinite(n) ? "" : n > 999 ? "999+" : String(Math.max(0, Math.round(n)));

export const cheer = (pct: number) =>
  pct >= 100 ? "All done!" : pct >= 60 ? "Almost there!" : pct > 0 ? "Great start!" : "Let's go!";
