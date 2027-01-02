// 动效来源：references/homepage/components/effects/blur-crossfade.tsx.
"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { useMotionPreference } from "../motion-preference";

/*
 * Blur Crossfade – swaps content with a soft blur while the box glides to the new size,
 * in a single self-contained file. Change `id` and the old content blurs out as the new one
 * blurs in; height (and optionally width) morphs from old to new.
 * The styles are injected below, so no extra files are needed.
 */

export type BlurCrossfadeProps = {
  /** Change this to swap – the children of the old id fade out, the new ones fade in */
  id: string | number;
  children?: ReactNode;
  /** Length of the swap in ms */
  duration?: number;
  /** Blur in px at the start and end of the fade */
  blur?: number;
  /** Which sides glide to the new size; "both" sizes the box to its content */
  morph?: "height" | "both" | "none";
  /** Root element – use span inside buttons and other inline content */
  as?: "div" | "span";
  className?: string;
  style?: CSSProperties;
};

type LayerSize = { width: number; height: number };
type Exit = LayerSize & { id: BlurCrossfadeProps["id"]; node: ReactNode; sequence: number };
type Morph = NonNullable<BlurCrossfadeProps["morph"]>;
type Swap = {
  lastId: BlurCrossfadeProps["id"];
  lastNode: ReactNode;
  size: LayerSize;
  busy: boolean;
  timer: number;
  counter: number;
};
type SetExit = (exit: Exit | null) => void;

function clearSwap(root: HTMLElement, state: Swap) {
  root.style.height = root.style.width = root.style.transition = "";
  root.removeAttribute("data-busy");
  state.busy = false;
}

function glideTo(
  root: HTMLElement,
  morph: Morph,
  duration: number,
  from: LayerSize,
  to: LayerSize,
) {
  if (morph !== "none") {
    root.style.transition = "none";
    root.style.height = `${from.height}px`;
    if (morph === "both") root.style.width = `${from.width}px`;
    void root.offsetHeight;
    const timing = `${duration}ms cubic-bezier(0.22, 1, 0.36, 1)`;
    root.style.transition =
      morph === "both" ? `height ${timing}, width ${timing}` : `height ${timing}`;
    root.style.height = `${to.height}px`;
    if (morph === "both") root.style.width = `${to.width}px`;
  }
}

function startSwap(
  root: HTMLElement,
  state: Swap,
  from: LayerSize,
  to: LayerSize,
  duration: number,
  morph: Morph,
  setExit: SetExit,
) {
  state.size = to;
  state.busy = true;
  root.setAttribute("data-busy", "");
  glideTo(root, morph, duration, from, to);
  state.timer = window.setTimeout(() => {
    clearSwap(root, state);
    setExit(null);
  }, duration + 30);
}

type LayerOptions = {
  id: BlurCrossfadeProps["id"];
  children: ReactNode;
  paused: boolean;
  duration: number;
  morph: Morph;
};

function updateLayers(
  root: HTMLElement,
  state: Swap,
  to: LayerSize,
  options: LayerOptions,
  setExit: SetExit,
) {
  const { id, children, paused, duration, morph } = options;

  // Also finish an in-flight swap when the user pauses without changing id.
  if (paused || duration <= 0) {
    state.lastId = id;
    state.lastNode = children;
    window.clearTimeout(state.timer);
    if (state.busy) {
      // Remove the measured outgoing layer before paint to avoid a stale overlay flash.
      setExit(null);
    }
    clearSwap(root, state);
    state.size = to;
    return;
  }
  if (id === state.lastId) {
    state.lastNode = children;
    return;
  }
  const leavingId = state.lastId;
  state.lastId = id;
  const leaving = state.lastNode;
  state.lastNode = children;
  window.clearTimeout(state.timer);

  // Mid-swap the box is already animating – start from where it is right now
  const bounds = root.getBoundingClientRect();
  const from = state.busy ? { width: bounds.width, height: bounds.height } : state.size;
  // Mount the measured outgoing snapshot before paint to prevent a new-content flash.
  setExit({ id: leavingId, node: leaving, sequence: ++state.counter, ...state.size });
  startSwap(root, state, from, to, duration, morph, setExit);
}

// Keep the resting size current when the content changes on its own
function observeLayer(layer: HTMLElement | null, state: Swap) {
  if (!layer || typeof ResizeObserver === "undefined") return;
  const observer = new ResizeObserver(() => {
    if (!state.busy) state.size = { width: layer.offsetWidth, height: layer.offsetHeight };
  });
  observer.observe(layer);
  state.size = { width: layer.offsetWidth, height: layer.offsetHeight };
  return () => observer.disconnect();
}

function useLayers(
  id: BlurCrossfadeProps["id"],
  children: ReactNode,
  duration: number,
  morph: Morph,
) {
  const rootRef = useRef<HTMLElement>(null);
  const layerRef = useRef<HTMLElement>(null);
  const { paused } = useMotionPreference();
  const [exit, setExit] = useState<Exit | null>(null);
  const swap = useRef<Swap>({
    lastId: id,
    lastNode: children,
    size: { width: 0, height: 0 },
    busy: false,
    timer: 0,
    counter: 0,
  });

  useLayoutEffect(() => {
    const state = swap.current;
    const root = rootRef.current;
    const layer = layerRef.current;
    if (!root || !layer) {
      state.lastNode = children;
      return;
    }
    const to = { width: layer.offsetWidth, height: layer.offsetHeight };
    updateLayers(root, state, to, { id, children, paused, duration, morph }, setExit);
  }, [id, children, duration, morph, paused]);

  useEffect(() => observeLayer(layerRef.current, swap.current), [id]);
  useEffect(() => () => window.clearTimeout(swap.current.timer), []);
  return { rootRef, layerRef, paused, exit };
}

function outgoingLayer(Layer: "div" | "span", exit: Exit) {
  return (
    <Layer
      key={`x-${exit.id}-${exit.sequence}`}
      className="ui-bx__layer ui-bx__layer--out"
      aria-hidden="true"
      inert
      style={{ width: exit.width || undefined }}
    >
      {exit.node}
    </Layer>
  );
}

export function BlurCrossfade({
  id,
  children,
  duration = 420,
  blur = 10,
  morph = "height",
  as: Tag = "div",
  className,
  style,
}: BlurCrossfadeProps) {
  const { rootRef, layerRef, paused, exit } = useLayers(id, children, duration, morph);
  const vars = {
    "--ui-bx-duration": `${duration}ms`,
    "--ui-bx-blur": `${blur}px`,
    ...style,
  } as CSSProperties;
  const Layer = Tag;
  return (
    <>
      <style href="ui-blur-crossfade" precedence="default">
        {css}
      </style>
      <Tag
        ref={rootRef as never}
        className={["ui-bx", `ui-bx--${morph}`, className].filter(Boolean).join(" ")}
        style={vars}
        data-paused={paused ? "" : undefined}
      >
        <Layer
          key={`c-${id}`}
          ref={layerRef as never}
          className={`ui-bx__layer${exit ? " ui-bx__layer--in" : ""}`}
        >
          {children}
        </Layer>
        {exit && outgoingLayer(Layer, exit)}
      </Tag>
    </>
  );
}

const css = /* css */ `
.ui-bx {
  --ui-bx-duration: 420ms;
  --ui-bx-blur: 10px;
  --ui-bx-ease: cubic-bezier(0.22, 1, 0.36, 1);
  position: relative;
  display: block;
}
.ui-bx--both {
  display: inline-block;
  vertical-align: top;
}
/* Clip only while swapping, so shadows and focus rings show the rest of the time */
.ui-bx[data-busy] { overflow: hidden; }

.ui-bx__layer { display: block; }
.ui-bx--both > .ui-bx__layer { width: max-content; }
.ui-bx__layer--out {
  position: absolute;
  top: 0;
  left: 0;
  pointer-events: none;
}
.ui-bx--height > .ui-bx__layer--out,
.ui-bx--none > .ui-bx__layer--out { right: 0; }
/* With width morph both layers stay centered in the gliding box */
.ui-bx--both > .ui-bx__layer--out { left: 50%; translate: -50% 0; }
.ui-bx--both > .ui-bx__layer--in { margin-left: 50%; translate: -50% 0; }

.ui-bx__layer--in {
  animation: ui-bx-in var(--ui-bx-duration) var(--ui-bx-ease) both;
}
.ui-bx__layer--out {
  animation: ui-bx-out calc(var(--ui-bx-duration) * 0.8) ease-in both;
}
/* A manual pause finishes a swap; it never freezes interactive content halfway. */
.ui-bx[data-paused] { transition: none !important; }
.ui-bx[data-paused] > .ui-bx__layer--in { animation: none; }
.ui-bx[data-paused] > .ui-bx__layer--out { display: none; }
@keyframes ui-bx-in {
  from { opacity: 0; filter: blur(var(--ui-bx-blur)); transform: scale(0.98); }
  to { opacity: 1; filter: blur(0); transform: scale(1); }
}
@keyframes ui-bx-out {
  from { opacity: 1; filter: blur(0); transform: scale(1); }
  to { opacity: 0; filter: blur(var(--ui-bx-blur)); transform: scale(1.02); }
}

@media (prefers-reduced-motion: reduce) {
  .ui-bx__layer--in, .ui-bx__layer--out { animation: none; }
  .ui-bx__layer--out { display: none; }
}

/* Dark mode: follows a .dark class or data-theme="dark" on any ancestor, e.g. <html>.
   The crossfade has no colors of its own – the content inside brings them. */
:where(.dark, [data-theme="dark"]) .ui-bx { color: inherit; }
`;
