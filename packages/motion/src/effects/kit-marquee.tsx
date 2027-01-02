// 动效来源：references/homepage/components/effects/kit-marquee.tsx.
"use client";

import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { useMotionPreference } from "../motion-preference";

type Playback = {
  animation: Animation | null;
  running: boolean;
  onScreen: boolean;
  rate: number;
};

function animateStrip(
  strip: HTMLDivElement,
  distance: number,
  speed: number,
  reverse: boolean,
  phase: number,
  playback: Playback,
) {
  playback.animation?.cancel();
  const duration = (distance / Math.max(1, speed)) * 1000;
  playback.animation = strip.animate(
    [
      { transform: "translateX(" + (reverse ? -distance : 0) + "px)" },
      { transform: "translateX(" + (reverse ? 0 : -distance) + "px)" },
    ],
    { easing: "linear", duration, iterations: Infinity },
  );
  playback.animation.currentTime = duration * phase;
  playback.animation.playbackRate = playback.rate;
}

function watchMarquee(
  node: HTMLDivElement,
  content: HTMLDivElement,
  strip: HTMLDivElement,
  speed: number,
  reverse: boolean,
  phase: number,
  playback: Playback,
) {
  const sync = () => {
    if (playback.running && playback.onScreen && !document.hidden) playback.animation?.play();
    else playback.animation?.pause();
  };
  let lastWidth = 0;
  const measure = () => {
    // Measure layout width, not the rotated/scaled ancestor's bounding box.
    const distance = content.offsetWidth;
    if (!distance || Math.abs(distance - lastWidth) < 1) return;
    lastWidth = distance;
    animateStrip(strip, distance, speed, reverse, phase, playback);
    sync();
  };
  const resize = new ResizeObserver(measure);
  resize.observe(content);
  const observer = new IntersectionObserver(([entry]) => {
    if (entry) playback.onScreen = entry.isIntersecting;
    sync();
  });
  observer.observe(node);
  document.addEventListener("visibilitychange", sync);
  measure();
  return () => {
    resize.disconnect();
    observer.disconnect();
    playback.animation?.cancel();
    document.removeEventListener("visibilitychange", sync);
  };
}

function useMarquee(speed: number, reverse: boolean, phase: number) {
  const root = useRef<HTMLDivElement>(null);
  const group = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const state = useRef<Playback>({ animation: null, running: true, onScreen: true, rate: 1 });
  const { paused } = useMotionPreference();

  useEffect(() => {
    const node = root.current;
    const content = group.current;
    const strip = track.current;
    if (!node || !content || !strip) return;
    return watchMarquee(node, content, strip, speed, reverse, phase, state.current);
  }, [speed, reverse, phase]);

  useLayoutEffect(() => {
    const playback = state.current;
    playback.running = !paused;
    const animation = playback.animation;
    if (!animation) return;
    if (paused) {
      animation.pause();
      animation.currentTime = 0;
    } else if (playback.onScreen && !document.hidden) animation.play();
  }, [paused]);

  const changeSpeed = (slow: boolean) => {
    const playback = state.current;
    playback.rate = slow ? 0.16 : 1;
    if (playback.animation) playback.animation.playbackRate = playback.rate;
  };
  return { root, track, group, paused, changeSpeed };
}

/** Shadcn UI Kit hero14 / MarqueeEffect, adapted to a measured horizontal loop.
 * Native ResizeObserver replaces react-use-measure; the measured transform runs
 * on the browser compositor. Native playback controls retain the exact position
 * across React motion-preference changes, hover, and offscreen/hidden-tab pauses.
 */
export function KitMarquee({
  children,
  speed = 26,
  reverse = false,
  phase = 0,
  className = "",
}: {
  children: ReactNode;
  speed?: number;
  reverse?: boolean;
  phase?: number;
  className?: string;
}) {
  const { root, track, group, paused, changeSpeed } = useMarquee(speed, reverse, phase);
  return (
    <div
      ref={root}
      className={["kit-marquee", className].filter(Boolean).join(" ")}
      data-still={paused || undefined}
      onMouseEnter={() => changeSpeed(true)}
      onMouseLeave={() => changeSpeed(false)}
    >
      <div ref={track} className="hero-lane-track">
        <div ref={group} className="hero-lane-group">
          {children}
        </div>
        <div className="hero-lane-group" aria-hidden="true" inert>
          {children}
        </div>
      </div>
    </div>
  );
}
