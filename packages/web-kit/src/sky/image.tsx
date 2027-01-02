"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { artURL } from "./art";

type ImageProps = {
  name: string;
  className?: string;
  style?: CSSProperties;
  eager?: boolean;
  width?: number;
  height?: number;
};

// 浏览器的原生懒加载会提前请求几屏外的图。首屏只取可见的小岛和小物件。
function useVisible(eager: boolean) {
  const ref = useRef<HTMLImageElement>(null);
  const [shown, show] = useState(false);
  useEffect(() => {
    if (eager || shown || !ref.current) return;
    if (!window.IntersectionObserver) {
      show(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) show(true);
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [eager, shown]);
  return { ref, visible: eager || shown };
}

export function SkyImage({ name, className = "", eager = false, ...size }: ImageProps) {
  const { ref, visible } = useVisible(eager);
  const [broken, setBroken] = useState<string>();
  return (
    <img
      {...size}
      alt=""
      aria-hidden="true"
      ref={ref}
      className={`sky-image ${className}`}
      draggable={false}
      data-unavailable={broken === name || undefined}
      decoding="async"
      loading={eager ? "eager" : "lazy"}
      src={visible ? artURL(name) : undefined}
      onError={() => setBroken(name)}
    />
  );
}
