import { useEffect, useRef, useState } from "react";
import { useMotionPreference } from "@jiaoji/web-kit/components/motion-preference";

export function useEntrance<Element extends HTMLElement>(
  enabled: boolean,
  threshold: number,
  onFallback: (element: Element) => void,
) {
  const ref = useRef<Element>(null);
  const { paused } = useMotionPreference();
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const element = ref.current;
    if (!element) return;
    if (typeof IntersectionObserver === "undefined") {
      onFallback(element);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setEntered(true);
          observer.disconnect();
        }
      },
      { threshold },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [enabled, threshold, onFallback, paused]);
  return { ref, paused, shown: !enabled || entered || paused };
}
