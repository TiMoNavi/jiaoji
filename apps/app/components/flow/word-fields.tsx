"use client";

import { useEffect, useRef, type CSSProperties } from "react";

/* 三种选词方式，都只用文字本身，不套框。 */

type FieldProps = { words: string[]; picked: string[]; onPick: (word: string) => void };

/* 字号、间距、高低都故意打乱，看起来才像词云，不像排队 */
const SIZES = [17, 33, 15, 24, 20, 38, 16, 28, 19];
const GAPS = [14, 52, 26, 86, 38, 8, 64];
const LIFTS = [-13, 10, -4, 16, -17, 3, 8, -9];
const PACE = [34, 47, 29, 53];

function movingWords(
  lane: { word: string; n: number }[],
  i: number,
  picked: string[],
  onPick: FieldProps["onPick"],
) {
  return [0, 1, 2, 3].map((copy) =>
    lane.map(({ word, n }) => {
      const size = SIZES[(n * 4 + i) % SIZES.length];
      return (
        <button
          key={`${copy}-${word}`}
          type="button"
          className="tp-word tp-bullet"
          data-on={picked.includes(word) || undefined}
          data-weight={size > 26 ? "big" : size < 19 ? "small" : undefined}
          aria-pressed={picked.includes(word)}
          aria-hidden={copy > 0 || undefined}
          tabIndex={copy > 0 ? -1 : 0}
          style={{
            fontSize: size,
            marginLeft: GAPS[(n * 3 + i) % GAPS.length],
            top: LIFTS[(n * 5 + i) % LIFTS.length],
          }}
          onClick={() => onPick(word)}
        >
          {word}
        </button>
      );
    }),
  );
}

/** 弹幕：大大小小的词分几层飘过，点一下就选中。鼠标停上去那一层会停住。 */
export function Danmaku({ words, picked, onPick }: FieldProps) {
  const lanes = [0, 1, 2, 3].map((lane) =>
    words.map((word, n) => ({ word, n })).filter(({ n }) => n % 4 === lane),
  );
  return (
    <div className="tp-danmaku">
      {lanes.map((lane, i) => (
        <div
          key={i}
          className="tp-lane"
          style={
            {
              "--speed": `${PACE[i]}s`,
              "--start": `${-i * 7.3}s`,
              "--dir": i % 2 ? "reverse" : "normal",
            } as CSSProperties
          }
        >
          <div className="tp-lane-track">{movingWords(lane, i, picked, onPick)}</div>
        </div>
      ))}
    </div>
  );
}

function useSphereElements() {
  const box = useRef<HTMLDivElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const spin = useRef({
    x: -0.25,
    y: 0,
    vx: 0,
    vy: 0.0022,
    dragging: false,
    moved: 0,
    px: 0,
    py: 0,
    hover: false,
  });
  return { box, items, spin };
}

function spherePoints(words: string[]) {
  const n = words.length;
  // 斐波那契球面：让词均匀铺开
  return words.map((_, i) => {
    const y = 1 - ((i + 0.5) / n) * 2;
    const r = Math.sqrt(1 - y * y);
    const a = i * Math.PI * (3 - Math.sqrt(5));
    return [Math.cos(a) * r, y, Math.sin(a) * r] as const;
  });
}

type SphereElements = ReturnType<typeof useSphereElements>;

function useRotation(words: string[], { box, items, spin }: SphereElements) {
  useEffect(() => {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const points = spherePoints(words);
    let frame = 0;
    const draw = () => {
      const s = spin.current;
      if (!s.dragging && !calm) {
        s.y += s.hover ? s.vy * 0.25 : s.vy;
        s.x += s.vx;
        s.vx *= 0.95;
        s.vy += (0.0022 - s.vy) * 0.03;
      }
      const w = box.current?.clientWidth ?? 600;
      const h = box.current?.clientHeight ?? 340;
      const rx = Math.min(w * 0.4, 290);
      const ry = h * (w < 500 ? 0.47 : 0.42);
      points.forEach(([x, y, z], i) => {
        const el = items.current[i];
        if (!el) return;
        const x1 = x * Math.cos(s.y) + z * Math.sin(s.y);
        const z1 = -x * Math.sin(s.y) + z * Math.cos(s.y);
        const y1 = y * Math.cos(s.x) - z1 * Math.sin(s.x);
        const z2 = y * Math.sin(s.x) + z1 * Math.cos(s.x);
        const depth = (z2 + 1) / 2;
        el.style.transform = `translate(-50%, -50%) translate3d(${x1 * rx}px, ${y1 * ry}px, 0) scale(${0.74 + depth * 0.52})`;
        el.style.opacity = String(0.42 + depth * 0.58);
        el.style.zIndex = String(Math.round(depth * 100));
      });
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [words]);
}

function selectableWords({ words, picked, onPick }: FieldProps, { items, spin }: SphereElements) {
  return words.map((word, i) => (
    <button
      key={word}
      ref={(el) => {
        items.current[i] = el;
      }}
      type="button"
      className="tp-word tp-sphere-word"
      data-on={picked.includes(word) || undefined}
      aria-pressed={picked.includes(word)}
      onClick={() => spin.current.moved < 8 && onPick(word)}
    >
      {word}
    </button>
  ));
}

/** 词球：词分布在一个缓慢转动的球面上，可以拖着转。 */
export function WordSphere({ words, picked, onPick }: FieldProps) {
  const elements = useSphereElements();
  useRotation(words, elements);
  const { box, spin } = elements;
  return (
    <div
      ref={box}
      className="tp-sphere"
      onPointerEnter={() => (spin.current.hover = true)}
      onPointerLeave={() => Object.assign(spin.current, { hover: false, dragging: false })}
      onPointerDown={(e) =>
        Object.assign(spin.current, { dragging: true, moved: 0, px: e.clientX, py: e.clientY })
      }
      onPointerUp={() => (spin.current.dragging = false)}
      onPointerMove={(e) => {
        const s = spin.current;
        if (!s.dragging) return;
        const dx = e.clientX - s.px;
        const dy = e.clientY - s.py;
        s.moved += Math.abs(dx) + Math.abs(dy);
        s.y += dx * 0.006;
        s.x -= dy * 0.006;
        s.vy = dx * 0.002;
        s.vx = -dy * 0.001;
        s.px = e.clientX;
        s.py = e.clientY;
      }}
    >
      {selectableWords({ words, picked, onPick }, elements)}
    </div>
  );
}

/** 浮词：兴趣从下往上慢慢浮起来。 */
export function RisingWords({ words, picked, onPick }: FieldProps) {
  return (
    <div className="tp-rising">
      {words.map((word, i) => (
        <button
          key={word}
          type="button"
          className="tp-word tp-rise-word"
          data-on={picked.includes(word) || undefined}
          data-size={i % 3}
          aria-pressed={picked.includes(word)}
          style={
            {
              left: `${8 + ((i * 37) % 84)}%`,
              animationDelay: `${-((i * 2.9) % 16)}s`,
              animationDuration: `${15 + (i % 4) * 3}s`,
            } as CSSProperties
          }
          onClick={() => onPick(word)}
        >
          {word}
        </button>
      ))}
    </div>
  );
}
