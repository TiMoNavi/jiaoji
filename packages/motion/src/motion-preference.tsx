"use client";

// 来源：references/homepage/components/motion-preference.tsx。
import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";

const MotionPreference = createContext<{ paused: boolean; toggle: () => void } | null>(null);
const mediaQuery = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(listener: () => void) {
  const media = window.matchMedia(mediaQuery);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}

const getReducedMotion = () => window.matchMedia(mediaQuery).matches;
const getServerReducedMotion = () => false;
const noToggle = () => undefined;

export function MotionPreferenceProvider({ children }: { children: ReactNode }) {
  const [manualPause, setManualPause] = useState(false);
  const reduced = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotion,
    getServerReducedMotion,
  );
  const paused = manualPause || reduced;

  useEffect(() => {
    const element = document.documentElement;
    element.dataset.motion = paused ? "paused" : "running";
    return () => {
      delete element.dataset.motion;
    };
  }, [paused]);

  return (
    <MotionPreference.Provider value={{ paused, toggle: () => setManualPause((value) => !value) }}>
      {children}
    </MotionPreference.Provider>
  );
}

export function useMotionPreference() {
  const preference = useContext(MotionPreference);
  const reduced = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotion,
    getServerReducedMotion,
  );
  return { reduced, paused: preference?.paused || reduced, toggle: preference?.toggle ?? noToggle };
}

export function SceneMotion({ active, children }: { active: boolean; children: ReactNode }) {
  const preference = useMotionPreference();
  return (
    <MotionPreference.Provider value={{ ...preference, paused: preference.paused || !active }}>
      {children}
    </MotionPreference.Provider>
  );
}
