// 来源：references/homepage/components/illustrations/frost-cloud.tsx（AffectUI Frost Cloud）。
"use client";

import { useEffect, useId, useRef } from "react";
import { useMotionPreference } from "../motion-preference";
import { about, CX, CY, EYES, FrostMotion, type CloudRefs } from "./frost-motion";

/*
 * Frost Cloud – a little cloud with eyes on a colored sky.
 * Frosted white and a little see-through, the sky shining through softly towards the bottom, eyes cut out of it.
 * It floats and breathes, turns a little to look left and right, blinks now and then,
 * follows the pointer with its eyes and gives a squishy bounce and a wink when clicked.
 * Everything moves on soft springs; it runs only while on screen and keeps still with prefers-reduced-motion.
 */

export type FrostCloudProps = {
  /** Fill the whole illustration with the sky gradient; false leaves the cloud on a transparent background */
  background?: boolean;
  paused?: boolean;
  /** "blue": a blue-to-cyan sky · "orange": a red-to-orange sky */
  color?: "blue" | "orange";
  /** The eyes follow the pointer while it's over the illustration */
  followPointer?: boolean;
  className?: string;
  /** Accessible description of the illustration */
  label?: string;
};

/* The cloud: puffs that melt into one shape through a soft "goo" filter */
const PUFFS = [
  { cx: 115, cy: 93, r: 43 }, // the big puff on top
  { cx: 163, cy: 111, r: 39 }, // right
  { cx: 156, cy: 155, r: 31 }, // bottom right
  { cx: 107, cy: 155, r: 35 }, // bottom
  { cx: 72, cy: 126, r: 34 }, // left
];
/** Fills the middle between the puffs */
const CORE = { x: 80, y: 100, width: 80, height: 65 };

/** A gradient stop whose color comes from a CSS variable, so the palette can change */
const Stop = ({ offset, color, opacity }: { offset: number; color: string; opacity?: number }) => (
  <stop offset={offset} style={{ stopColor: `var(--ui-fc-${color})`, stopOpacity: opacity }} />
);

type CloudId = (name: string) => string;

function useCloudMotion(followPointer: boolean, globalPaused: boolean, paused: boolean) {
  const root = useRef<HTMLDivElement>(null);
  const floatRef = useRef<SVGGElement>(null);
  const turnRef = useRef<SVGGElement>(null);
  const eyesRef = useRef<SVGGElement>(null);
  const leftEye = useRef<SVGGElement>(null);
  const rightEye = useRef<SVGGElement>(null);
  const shineRef = useRef<SVGEllipseElement>(null);
  const shadowRef = useRef<SVGEllipseElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const refs = { floatRef, turnRef, eyesRef, leftEye, rightEye, shineRef, shadowRef };
    return new FrostMotion(el, refs, paused || globalPaused, followPointer).attach();
  }, [followPointer, globalPaused, paused]);
  return { root, refs: { floatRef, turnRef, eyesRef, leftEye, rightEye, shineRef, shadowRef } };
}

function cloudEye(id: CloudId, x: number, ref: CloudRefs["leftEye"], side: string) {
  const pill = { x, y: EYES.y, width: EYES.w, height: EYES.h, rx: EYES.w / 2 };
  return (
    <g ref={ref}>
      {/* A soft shade around the hole, then the sky color inside with a slightly darker inner edge at the top */}
      <rect
        {...pill}
        x={x - 1.5}
        y={EYES.y - 1}
        width={EYES.w + 3}
        height={EYES.h + 3}
        rx={EYES.w / 2 + 1.5}
        className="ui-fc__eye-drop"
        filter={`url(#${id("edge")})`}
      />
      <rect {...pill} fill={`url(#${id("hole")})`} />
      <clipPath id={id(`clip-${side}`)}>
        <rect {...pill} />
      </clipPath>
      <rect
        {...pill}
        y={EYES.y + 2.5}
        className="ui-fc__eye-shade"
        fill="none"
        strokeWidth="5"
        filter={`url(#${id("edge")})`}
        clipPath={`url(#${id(`clip-${side}`)})`}
      />
    </g>
  );
}

function cloudFilters(id: CloudId) {
  return (
    <>
      {/* Blur, then sharpen the edge again: the puffs melt into one soft cloud */}
      <filter id={id("goo")} x="0" y="0" width="240" height="240" filterUnits="userSpaceOnUse">
        <feGaussianBlur stdDeviation="3.5" />
        <feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 28 -12" />
      </filter>
      <filter id={id("soft")} x="0" y="0" width="240" height="240" filterUnits="userSpaceOnUse">
        <feGaussianBlur stdDeviation="12" />
      </filter>
      <filter id={id("halo")} x="0" y="0" width="240" height="240" filterUnits="userSpaceOnUse">
        <feGaussianBlur stdDeviation="9" />
      </filter>
      <filter id={id("edge")} x="0" y="0" width="240" height="240" filterUnits="userSpaceOnUse">
        <feGaussianBlur stdDeviation="1.6" />
      </filter>
      <filter id={id("shade")} x="0" y="0" width="240" height="240" filterUnits="userSpaceOnUse">
        <feGaussianBlur stdDeviation="5" />
      </filter>
    </>
  );
}

function cloudDefinitions(id: CloudId, puffs: React.ReactNode) {
  return (
    <defs>
      {cloudFilters(id)}
      <g id={id("shape")} filter={`url(#${id("goo")})`}>
        {puffs}
        <rect {...CORE} />
      </g>
      <mask id={id("mask")} maskUnits="userSpaceOnUse" x="0" y="0" width="240" height="240">
        <use href={`#${id("shape")}`} fill="#fff" />
      </mask>
      <linearGradient
        id={id("frost")}
        x1="0"
        y1="50"
        x2="0"
        y2="192"
        gradientUnits="userSpaceOnUse"
      >
        <Stop offset={0} color="white" />
        <Stop offset={1} color="frost" opacity={0.97} />
      </linearGradient>
      <linearGradient id={id("hole")} x1="0" y1="0" x2="0" y2="1">
        <Stop offset={0} color="hole-1" />
        <Stop offset={1} color="hole-2" />
      </linearGradient>
    </defs>
  );
}

function cloudBody(id: CloudId, puffs: React.ReactNode, shineRef: CloudRefs["shineRef"]) {
  return (
    <>
      {/* A soft halo around the cloud, and a fine edge right around it that keeps it crisp on white */}
      <use href={`#${id("shape")}`} className="ui-fc__halo" filter={`url(#${id("halo")})`} />
      <use href={`#${id("shape")}`} className="ui-fc__edge" filter={`url(#${id("edge")})`} />
      <g mask={`url(#${id("mask")})`}>
        <rect width="240" height="240" fill={`url(#${id("frost")})`} />
        {/* The sky shines through softly towards the bottom left; the edge stays bright white all around */}
        <g
          filter={`url(#${id("soft")})`}
          className="ui-fc__tint"
          transform={`translate(-6 18) ${about(CX, CY, "scale(0.84 0.78)")}`}
        >
          {puffs}
          <rect {...CORE} />
        </g>
        <ellipse
          ref={shineRef}
          cx="108"
          cy="78"
          rx="34"
          ry="14"
          fill="#fff"
          opacity="0.75"
          filter={`url(#${id("shade")})`}
        />
      </g>
    </>
  );
}

function cloudScene(id: CloudId, refs: CloudRefs) {
  const { floatRef, turnRef, eyesRef, leftEye, rightEye, shineRef, shadowRef } = refs;
  const puffs = PUFFS.map((p, i) => <circle key={i} {...p} />);
  return (
    <svg viewBox="0 0 240 240" aria-hidden="true">
      {cloudDefinitions(id, puffs)}
      <ellipse
        ref={shadowRef}
        className="ui-fc__shadow"
        cx={CX}
        cy="210"
        rx="54"
        ry="7"
        filter={`url(#${id("shade")})`}
      />

      <g ref={floatRef}>
        <g ref={turnRef}>
          {cloudBody(id, puffs, shineRef)}
          <g ref={eyesRef}>
            {cloudEye(id, EYES.left, leftEye, "l")}
            {cloudEye(id, EYES.right, rightEye, "r")}
          </g>
        </g>
      </g>
    </svg>
  );
}

export function FrostCloud({
  background = true,
  paused = false,
  color = "blue",
  followPointer = true,
  className,
  label = "磨砂云朵",
}: FrostCloudProps) {
  const { paused: globalPaused } = useMotionPreference();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const id = (name: string) => `fc${uid}-${name}`;

  const { root, refs } = useCloudMotion(followPointer, globalPaused, paused);
  return (
    <div
      ref={root}
      className={["ui-fc", className].filter(Boolean).join(" ")}
      data-bg={background || undefined}
      data-color={color}
      role="img"
      aria-label={label}
    >
      {/* React 19 hoists this into <head> once, no matter how many clouds render */}
      <style href="ui-frost-cloud" precedence="default">
        {css}
      </style>
      {cloudScene(id, refs)}
    </div>
  );
}

/* ---------- Styles ---------- */

const css = /* css */ `
/* Palette as variables – blue, or red-orange via data-color="orange" */
.ui-fc {
  --ui-fc-sky-top: #2475ea;
  --ui-fc-sky-bottom: #4ac8f5;
  --ui-fc-sky-light: rgba(110, 225, 255, 0.55);
  --ui-fc-white: #ffffff;
  --ui-fc-frost: #eef8ff;
  --ui-fc-tint: rgba(70, 165, 235, 0.2);
  --ui-fc-hole-1: #3aaef2;
  --ui-fc-hole-2: #62cdfa;
  --ui-fc-eye-drop: rgba(40, 130, 210, 0.1);
  --ui-fc-eye-shade: rgba(10, 90, 190, 0.24);
  --ui-fc-halo: rgba(30, 150, 255, 0.2);
  --ui-fc-edge: rgba(20, 120, 240, 0.4);
  --ui-fc-shadow: rgba(10, 90, 200, 0.55);
  --ui-fc-ground: rgba(10, 80, 190, 0.4);
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  aspect-ratio: 1;
  cursor: pointer;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
  touch-action: manipulation;
}
.ui-fc[data-color="orange"] {
  --ui-fc-sky-top: #e94135;
  --ui-fc-sky-bottom: #fa9842;
  --ui-fc-sky-light: rgba(255, 205, 150, 0.5);
  --ui-fc-frost: #fff5f0;
  --ui-fc-tint: rgba(235, 110, 70, 0.2);
  --ui-fc-hole-1: #f05f42;
  --ui-fc-hole-2: #fba05b;
  --ui-fc-eye-drop: rgba(200, 70, 40, 0.1);
  --ui-fc-eye-shade: rgba(170, 40, 20, 0.24);
  --ui-fc-halo: rgba(240, 100, 60, 0.2);
  --ui-fc-edge: rgba(220, 80, 40, 0.4);
  --ui-fc-shadow: rgba(170, 50, 20, 0.5);
  --ui-fc-ground: rgba(150, 30, 10, 0.36);
}
.ui-fc svg { display: block; width: 100%; max-width: 320px; overflow: visible; }
.ui-fc__halo { fill: var(--ui-fc-halo); }
.ui-fc__edge { fill: var(--ui-fc-edge); }
.ui-fc__shadow { fill: var(--ui-fc-shadow); }
.ui-fc__tint { fill: var(--ui-fc-tint); }
.ui-fc__eye-drop { fill: var(--ui-fc-eye-drop); }
.ui-fc__eye-shade { stroke: var(--ui-fc-eye-shade); }

/* The sky: darker at the top, lighter at the bottom, a brighter patch behind the cloud – fills the whole box */
.ui-fc[data-bg] {
  --ui-fc-halo: rgba(255, 255, 255, 0.75);
  --ui-fc-edge: rgba(255, 255, 255, 0.5);
  --ui-fc-shadow: var(--ui-fc-ground);
  background:
    radial-gradient(60% 55% at 62% 42%, var(--ui-fc-sky-light), transparent 70%),
    linear-gradient(180deg, var(--ui-fc-sky-top), var(--ui-fc-sky-bottom));
}

/* Dark mode: follows a .dark class or data-theme="dark" on any ancestor, e.g. <html> – a deeper sky */
:where(.dark, [data-theme="dark"]) .ui-fc {
  --ui-fc-sky-top: #1659c8;
  --ui-fc-sky-bottom: #2aa6e6;
  --ui-fc-sky-light: rgba(90, 205, 255, 0.45);
  --ui-fc-ground: rgba(5, 50, 140, 0.5);
}
:where(.dark, [data-theme="dark"]) .ui-fc[data-color="orange"] {
  --ui-fc-sky-top: #bf2722;
  --ui-fc-sky-bottom: #ed701d;
  --ui-fc-sky-light: rgba(255, 175, 120, 0.42);
  --ui-fc-ground: rgba(110, 15, 5, 0.5);
}
:where(.dark, [data-theme="dark"]) .ui-fc:not([data-bg]) {
  --ui-fc-halo: rgba(255, 255, 255, 0.35);
  --ui-fc-edge: rgba(255, 255, 255, 0.25);
}
`;
