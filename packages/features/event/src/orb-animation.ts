import type { EventPerson, PlanetPerson } from "@jiaoji/schema";
import { useLayoutEffect, useRef, useMemo, useState } from "react";
import type { PointerEvent } from "react";

const ORB_LIMIT = 36;

export type OrbMember = EventPerson | PlanetPerson;

function useOrbState<T extends OrbMember>(people: T[], dots: number) {
  const box = useRef<HTMLDivElement>(null);
  const nodes = useRef<(HTMLElement | null)[]>([]);
  const spin = useRef({
    x: -0.32,
    y: 0,
    vx: 0,
    vy: 0.0028,
    dragging: false,
    moved: 0,
    px: 0,
    py: 0,
    hover: false,
    focused: false,
  });
  const [spot, setSpot] = useState<number | null>(null);
  // 每个人当前离屏幕多近（0 背面，1 正面）：点亮时只挑转到正面的人
  const depths = useRef<number[]>([]);
  // 球上最多放这么多人，其余的在下面的名单里
  const shown = useMemo(() => people.slice(0, ORB_LIMIT), [people]);
  const count = shown.length || dots;
  const lanes = useMemo(() => {
    if (people.length < 4) return [];
    const names = people.map((person) => person.display_name);
    return [0, 1, 2].map((lane) => names.filter((_, index) => index % 3 === lane));
  }, [people]);
  return { box, nodes, spin, spot, setSpot, depths, shown, count, lanes };
}

type OrbState = ReturnType<typeof useOrbState>;

function spherePoints(count: number) {
  // 斐波那契球面：让人均匀铺开
  return Array.from({ length: count }, (_, i) => {
    const y = 1 - ((i + 0.5) / count) * 2;
    const r = Math.sqrt(1 - y * y);
    const a = i * Math.PI * (3 - Math.sqrt(5));
    return [Math.cos(a) * r, y, Math.sin(a) * r] as const;
  });
}

function drawFrame(
  { spin, nodes, depths, box }: OrbState,
  calm: boolean,
  points: ReturnType<typeof spherePoints>,
) {
  const rotation = spin.current;
  if (!rotation.dragging && !rotation.focused && !calm) {
    rotation.y += rotation.hover ? 0 : rotation.vy;
    rotation.x += rotation.vx;
    rotation.vx *= 0.95;
    rotation.vy += (0.0028 - rotation.vy) * 0.03;
  }
  const width = box.current?.clientWidth ?? 520;
  const height = box.current?.clientHeight ?? 360;
  const radius = Math.min(width * 0.4, height * 0.42, 230);
  points.forEach(([x, y, z], i) => {
    const element = nodes.current[i];
    if (!element) return;
    const x1 = x * Math.cos(rotation.y) + z * Math.sin(rotation.y);
    const z1 = -x * Math.sin(rotation.y) + z * Math.cos(rotation.y);
    const y1 = y * Math.cos(rotation.x) - z1 * Math.sin(rotation.x);
    const z2 = y * Math.sin(rotation.x) + z1 * Math.cos(rotation.x);
    const depth = (z2 + 1) / 2;
    depths.current[i] = depth;
    const scale = 0.62 + depth * 0.5;
    const margin = Math.min(width * 0.16, 63) * scale;
    const dx = x1 * Math.min(radius, width * 0.5 - margin);
    element.style.transform = `translate(-50%, -50%) translate3d(${dx}px, ${y1 * radius}px, 0) scale(${scale})`;
    element.style.opacity = String(0.28 + depth * 0.72);
    element.style.zIndex = String(Math.round(depth * 100));
    // 转到背面的人名字淡掉，只留头像
    if (depth < 0.42) element.dataset.back = "";
    else delete element.dataset.back;
  });
}

function animateOrb(orb: OrbState) {
  const { count, shown, depths, setSpot } = orb;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const points = spherePoints(count);
  let frame = 0;
  const draw = () => {
    drawFrame(orb, reduced.matches, points);
    frame = requestAnimationFrame(draw);
  };
  draw();
  // 每隔一会儿点亮一位，像在人群里认出一个人
  const pick = () => {
    if (reduced.matches) return;
    const front = depths.current
      .map((depth, i) => (depth > 0.6 ? i : -1))
      .filter((i) => i >= 0 && i < shown.length);
    const pool = front.length ? front : shown.map((_, i) => i);
    setSpot(pool[Math.floor(Math.random() * pool.length)] ?? null);
  };
  const timer = !shown.length ? 0 : window.setInterval(pick, 2600);
  return () => {
    cancelAnimationFrame(frame);
    window.clearInterval(timer);
  };
}

export function useOrbAnimation<T extends OrbMember>(people: T[], dots: number) {
  const orb = useOrbState(people, dots);
  const { count, shown } = orb;
  useLayoutEffect(() => animateOrb(orb), [count, shown.length]);
  return orb;
}

export function dragOrb(spin: OrbState["spin"], e: PointerEvent<HTMLDivElement>) {
  const rotation = spin.current;
  if (!rotation.dragging) return;
  const dx = e.clientX - rotation.px;
  const dy = e.clientY - rotation.py;
  rotation.moved += Math.abs(dx) + Math.abs(dy);
  rotation.y += dx * 0.006;
  rotation.x -= dy * 0.006;
  rotation.vy = dx * 0.002;
  rotation.vx = -dy * 0.001;
  rotation.px = e.clientX;
  rotation.py = e.clientY;
}
