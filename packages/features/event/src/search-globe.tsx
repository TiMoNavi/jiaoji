"use client";
import type { ReactNode } from "react";
import { dragOrb, useOrbAnimation } from "./orb-animation";
type OrbState = ReturnType<typeof useOrbAnimation>;

export function OrbFrame({ orb, children }: { orb: OrbState; children: ReactNode }) {
  const { box, spin } = orb;
  return (
    <div
      ref={box}
      className="ev-orb"
      onPointerEnter={() => (spin.current.hover = true)}
      onPointerLeave={() => Object.assign(spin.current, { hover: false, dragging: false })}
      onPointerDown={(e) =>
        Object.assign(spin.current, { dragging: true, moved: 0, px: e.clientX, py: e.clientY })
      }
      onPointerUp={() => (spin.current.dragging = false)}
      onPointerCancel={() => Object.assign(spin.current, { dragging: false, hover: false })}
      onPointerMove={(event) => dragOrb(spin, event)}
    >
      <span className="ev-orb-core" aria-hidden="true">
        <i />
      </span>
      <span className="ev-orb-ring" aria-hidden="true" />
      <span className="ev-orb-ring ev-orb-ring-2" aria-hidden="true" />
      {children}
    </div>
  );
}

type Dots = {
  orb: OrbState;
  dots: number;
  names?: readonly string[];
  onSelect?: (index: number) => void;
};
export function OrbDots({ orb, dots, names, onSelect }: Dots) {
  const { nodes, spin } = orb;
  return Array.from({ length: dots }, (_, i) => {
    const remember = (el: HTMLElement | null) => {
      nodes.current[i] = el;
    };
    const index = (i - 2) / 4;
    const name = Number.isInteger(index) ? names?.[index] : undefined;
    if (!name || !onSelect)
      return <span key={i} ref={remember} className="ev-orb-dot" aria-hidden="true" />;
    return (
      <button
        type="button"
        key={i}
        ref={remember}
        className="ev-orb-person find-star"
        aria-label={"查看" + name + "的主页"}
        onClick={(event) => {
          if (!event.detail || spin.current.moved < 8) onSelect(index);
        }}
      >
        {name}
      </button>
    );
  });
}

type SearchProps = { names: readonly string[]; onSelect: (index: number) => void };
/** 找人入口只使用上层已复验的推荐。光点是装饰，不代表在场人数。 */
export function SearchGlobe({ names, onSelect }: SearchProps) {
  const dots = 24;
  const orb = useOrbAnimation([], dots);
  return (
    <OrbFrame orb={orb}>
      <OrbDots orb={orb} dots={dots} names={names} onSelect={onSelect} />
    </OrbFrame>
  );
}
