"use client";

import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { animateGradient } from "./iris-motion";
import { IRIS_COLORS } from "./iris-webgl";

/*
 * Iris Gradient – a soft, dreamy backdrop of warped colour drawn live in WebGL.
 * Noise is warped twice into soft folded bands, coloured with five tones (paper, light, mid, deep, accent),
 * rendered at a third of the size and blurred, and faded into the paper colour towards the top.
 * Every moving offset travels on a small closed orbit, so one loop always returns to where it started and the
 * field never drifts into an uneven corner. A small regulator keeps the colour evenly spread: it measures how much
 * colour shows, and how it splits left and right, and nudges the strength back towards the loop's average.
 * Runs only while on screen; prefers-reduced-motion and speed 0 keep a still frame; without WebGL a CSS gradient
 * in the same colours stands in.
 */

export type IrisGradientProps = {
  /** Content rendered above the gradient */
  children?: ReactNode;
  /** Own colours: [paper, light, mid, deep, accent] – paper should match the background */
  colors?: [string, string, string, string, string];
  /** Seconds per loop; 0 keeps a still frame */
  speed?: number;
  /** How strongly the colour fades into the paper towards the top, 0–1 */
  fade?: number;
  /** How strong the colour is, 0–1 */
  intensity?: number;
  className?: string;
  style?: CSSProperties;
};

export function IrisGradient({
  children,
  colors,
  speed = 20,
  fade = 1,
  intensity = 0.75,
  className,
  style,
}: IrisGradientProps) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    return animateGradient(el, speed, fade, intensity);
    // colors changes the CSS variables – a fresh start reads them again
  }, [speed, fade, intensity, colors?.join()]);

  const own = colors
    ? (Object.fromEntries(IRIS_COLORS.map((v, i) => [v, colors[i]])) as CSSProperties)
    : undefined;

  return (
    <div
      ref={root}
      className={["ui-irg", className].filter(Boolean).join(" ")}
      style={{ ...own, ...style }}
    >
      {/* React 19 hoists this into <head> once, no matter how many instances render */}
      <style href="ui-iris-gradient" precedence="default">
        {css}
      </style>
      <div className="ui-irg-fallback" aria-hidden="true" />
      {/* The WebGL canvas is added here by the effect */}
      {children != null && <div className="ui-irg-content">{children}</div>}
    </div>
  );
}

/* ---------- Styles ---------- */

const css = /* css */ `
.ui-irg {
  position: relative;
  container-type: inline-size;
  overflow: hidden;
  isolation: isolate;
  background: var(--ui-irg-paper);
}
/* Colours: paper, light, mid, deep, accent */
.ui-irg { --ui-irg-paper: #f8f7ff; --ui-irg-light: #ddd7ff; --ui-irg-mid: #ac9df6; --ui-irg-deep: #6a50df; --ui-irg-accent: #f3b6e3; }
:where(.dark, [data-theme="dark"]) .ui-irg { --ui-irg-paper: #111113; --ui-irg-light: #1f1a3d; --ui-irg-mid: #6a52d6; --ui-irg-deep: #b3a4ff; --ui-irg-accent: #c1509f; }

/* Stands in until the first frame, and stays when WebGL is missing */
.ui-irg-fallback {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(72% 80% at 14% 100%, color-mix(in srgb, var(--ui-irg-mid) 70%, transparent), transparent 72%),
    radial-gradient(60% 72% at 86% 100%, color-mix(in srgb, var(--ui-irg-accent) 55%, transparent), transparent 74%),
    radial-gradient(40% 50% at 50% 100%, color-mix(in srgb, var(--ui-irg-deep) 35%, transparent), transparent 70%);
}
/* Bigger than the box, so the blur leaves no soft edge; the blur grows with the width */
.ui-irg-canvas {
  position: absolute;
  inset: -8%;
  width: 116%;
  height: 116%;
  display: block;
  filter: blur(clamp(5px, 1.7cqw, 22px));
  opacity: 0;
  transition: opacity 0.4s ease-out;
}
.ui-irg[data-ready] .ui-irg-canvas { opacity: 1; }
.ui-irg-content { position: relative; z-index: 1; height: 100%; }

@media (prefers-reduced-motion: reduce) {
  .ui-irg-canvas { transition: none; }
}
`;
