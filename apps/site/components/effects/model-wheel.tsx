"use client";

import { useEffect, useRef } from "react";
import { useMotionPreference } from "@jiaoji/web-kit/components/motion-preference";
import { placeRows, WheelMotion, ROW_HEIGHT } from "./wheel-motion";

/*
 * Model Wheel – AI model names on a turning drum.
 * The list sits on a cylinder: rows bend away and fade towards the top and bottom edge.
 * Every few seconds the drum rolls one model further and locks onto it like a magnet;
 * the model in the middle sits on a soft gray fill that follows the length of its name.
 * Grab it and spin it: a flick keeps it turning, then it snaps onto the closest model. Hover holds it.
 * Runs only while on screen; prefers-reduced-motion keeps it still.
 */

export type WheelModel = { name: string; viewBox: string; color: string; d: string };

export type ModelWheelProps = {
  /** Models on the wheel – brand marks as a single SVG path; at least 7 keep the drum full */
  models: WheelModel[];
  /** Milliseconds a model stays selected before the wheel turns on */
  hold?: number;
  className?: string;
  /** Accessible description of the scene */
  label?: string;
};

function useWheelMotion(models: WheelModel[], hold: number) {
  const { paused } = useMotionPreference();
  const root = useRef<HTMLDivElement>(null);
  const lastOffset = useRef(0);
  const rows = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const count = models.length;
    placeRows(element, rows, lastOffset.current, count);
    if (paused) return;
    const motion = new WheelMotion(element, rows, count, hold, lastOffset.current);
    const stop = motion.start();
    return () => {
      lastOffset.current = motion.offset;
      stop();
    };
  }, [models, hold, paused]);
  return { root, rows };
}

function modelRows(models: WheelModel[], rows: ReturnType<typeof useWheelMotion>["rows"]) {
  return models.map((model, index) => (
    <div
      key={model.name}
      ref={(node) => {
        rows.current[index] = node;
      }}
      className="ui-mw-row"
      style={{ opacity: index === 0 ? 1 : 0 }}
    >
      <span className="ui-mw-label">
        <svg
          viewBox={model.viewBox}
          style={{ color: model.color === "currentColor" ? undefined : model.color }}
        >
          <path d={model.d} fill="currentColor" />
        </svg>
        {model.name}
      </span>
    </div>
  ));
}

export function ModelWheel({
  models,
  hold = 1500,
  className,
  label = "AI models on a turning wheel, one after another lands in the middle",
}: ModelWheelProps) {
  const { root, rows } = useWheelMotion(models, hold);
  return (
    <div
      ref={root}
      className={["ui-mw", className].filter(Boolean).join(" ")}
      role="img"
      aria-label={label}
    >
      {/* React 19 hoists this into <head> once, no matter how many instances render */}
      <style href="ui-model-wheel" precedence="default">
        {css}
      </style>
      <div className="ui-mw-fill" aria-hidden="true" />
      <div className="ui-mw-drum" aria-hidden="true">
        {modelRows(models, rows)}
      </div>
    </div>
  );
}

/* ---------- Styles ---------- */

const css = /* css */ `
.ui-mw {
  touch-action: pan-y;
  cursor: grab;
  --ui-mw-ink: #171717;
  --ui-mw-muted: #8f8f8f;
  --ui-mw-fill: rgba(0, 0, 0, 0.05);
  --ui-mw-mark: #171717;
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  height: ${ROW_HEIGHT * 7}px;
  font-family: inherit;
  -webkit-font-smoothing: antialiased;
  user-select: none;
}
/* The selected model sits on a soft gray fill that follows the length of its name */
.ui-mw-fill {
  position: absolute;
  top: 50%;
  left: 50%;
  width: var(--ui-mw-fill-w, 140px);
  height: ${ROW_HEIGHT - 6}px;
  translate: -50% -50%;
  border-radius: 11px;
  background: var(--ui-mw-fill);
  transition: width 420ms cubic-bezier(0.22, 1, 0.36, 1);
}
.ui-mw-drum {
  position: absolute;
  inset: 0;
  perspective: 560px;
  transform-style: preserve-3d;
  /* Rows fade out softly at both ends of the drum */
  -webkit-mask-image: linear-gradient(to bottom, transparent, #000 22%, #000 78%, transparent);
  mask-image: linear-gradient(to bottom, transparent, #000 22%, #000 78%, transparent);
}
.ui-mw-row {
  position: absolute;
  top: 50%;
  left: 0;
  right: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  height: ${ROW_HEIGHT}px;
  margin-top: ${-ROW_HEIGHT / 2}px;
  backface-visibility: hidden;
  font-size: 16px;
  font-weight: 450;
  letter-spacing: -0.01em;
  color: var(--ui-mw-muted);
  will-change: transform, opacity;
}
.ui-mw[data-dragging] { cursor: grabbing; }
.ui-mw-label { display: inline-flex; align-items: center; gap: 10px; }
.ui-mw-row svg { flex: none; width: 18px; height: 18px; color: var(--ui-mw-mark); }
.ui-mw-row[data-active] { font-weight: 500; color: var(--ui-mw-ink); }

/* Dark mode: follows a .dark class or data-theme="dark" on any ancestor */
:where(.dark, [data-theme="dark"]) .ui-mw {
  --ui-mw-ink: #ededed;
  --ui-mw-muted: #8a8a8f;
  --ui-mw-fill: rgba(255, 255, 255, 0.07);
  --ui-mw-mark: #ededed;
}
`;
