"use client";

import { useEffect, useRef } from "react";

/*
 * 封面右侧的网络图：template.js 的 coverMesh() 原样移植（画布、点位、动画公式都没改）。
 * 只在画面可见、且没有开“减少动态效果”时才动；开了就画一帧静态的。
 */
const POINTS: Array<[number, number]> = [
  [147, 66],
  [256, 63],
  [277, 139],
  [245, 201],
  [150, 206],
  [133, 148],
];

export function CoverMesh() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    context.scale(2, 2);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false;
    let frame = 0;

    function draw(time: number) {
      if (!context) return;
      const phase = time / 1800;
      const x = 210 + Math.sin(phase) * 3;
      const y = 123 + Math.cos(phase) * 3;
      context.clearRect(0, 0, 420, 246);
      POINTS.forEach(([baseX, baseY], index) => {
        const endX = baseX + 7 * Math.sin(phase + index * 1.9);
        const endY = baseY + 6 * Math.cos(phase + index * 1.1);
        context.strokeStyle = "rgba(117, 42, 248, .28)";
        context.beginPath();
        context.moveTo(x, y);
        context.lineTo(endX, endY);
        context.stroke();
        context.fillStyle = "#782cff";
        context.beginPath();
        context.arc(endX, endY, 2.25, 0, Math.PI * 2);
        context.fill();
      });
      context.save();
      context.fillStyle = "#782cff";
      context.shadowColor = "rgba(131, 55, 255, .55)";
      context.shadowBlur = 18;
      context.beginPath();
      context.arc(x, y, 4.25, 0, Math.PI * 2);
      context.fill();
      context.restore();
    }

    function update() {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      if (reduced.matches) {
        draw(0);
      } else if (visible && !document.hidden) {
        frame = requestAnimationFrame((time) => {
          draw(time);
          update();
        });
      }
    }

    draw(0);
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? false;
      update();
    });
    observer.observe(canvas);
    reduced.addEventListener("change", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      observer.disconnect();
      reduced.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);

  return <canvas ref={ref} className="cover-mesh" width={840} height={492} aria-hidden="true" />;
}
