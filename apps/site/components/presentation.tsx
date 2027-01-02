"use client";

import {
  Children,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";
import { ArrowDown } from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { SceneMotion, useMotionPreference } from "@jiaoji/web-kit/components/motion-preference";
import { listenForNavigation, sceneIndex, scenes, type NavigateScene } from "./presentation-input";

function useSceneState() {
  const [active, setActive] = useState(0);
  const [leaving, setLeaving] = useState<number | null>(null);
  const [direction, setDirection] = useState(1);
  const { paused } = useMotionPreference();
  const activeRef = useRef(0);
  const panels = useRef<(HTMLDivElement | null)[]>([]);
  const shell = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLElement>(null);
  const finish = useRef(0);
  const lockedUntil = useRef(0);
  const lightFrame = useRef(0);
  const pendingFocus = useRef<number | null>(null);
  // 等目标章节真正解除 inert。动画帧可能早于 React 提交，浏览器会忽略当时的 focus。
  useLayoutEffect(() => {
    if (pendingFocus.current !== active) return;
    pendingFocus.current = null;
    panels.current[active]?.focus({ preventScroll: true });
  }, [active]);
  return {
    active,
    setActive,
    leaving,
    setLeaving,
    direction,
    setDirection,
    paused,
    activeRef,
    pendingFocus,
    panels,
    shell,
    stage,
    finish,
    lockedUntil,
    lightFrame,
  };
}
type SceneState = ReturnType<typeof useSceneState>;

function useGoTo({
  activeRef,
  pendingFocus,
  panels,
  finish,
  setDirection,
  setLeaving,
  setActive,
  lockedUntil,
  paused,
}: SceneState) {
  return useCallback(
    (next: number, updateUrl = true, align: "start" | "end" = "start", focus = false) => {
      if (next < 0 || next >= scenes.length || next === activeRef.current) return;
      const previous = activeRef.current;
      pendingFocus.current =
        focus || panels.current[previous]?.contains(document.activeElement) ? next : null;
      activeRef.current = next;
      clearTimeout(finish.current);
      setDirection(next > previous ? 1 : -1);
      setLeaving(paused ? null : previous);
      setActive(next);
      lockedUntil.current = performance.now() + (paused ? 180 : 950);
      if (updateUrl) history.pushState(null, "", "#" + scenes[next].id);
      const panel = panels.current[next];
      if (panel) panel.scrollTop = align === "end" ? panel.scrollHeight : 0;
      finish.current = window.setTimeout(() => setLeaving(null), paused ? 0 : 760);
    },
    [paused],
  );
}

function useNavigation(
  { activeRef, panels, stage, finish, lockedUntil, lightFrame }: SceneState,
  goTo: NavigateScene,
) {
  useEffect(() => {
    const synchronize = () => {
      const id = location.hash.slice(1);
      const index = sceneIndex(id);
      if (index >= 0) goTo(index, false);
    };
    const frame = requestAnimationFrame(synchronize);
    window.addEventListener("hashchange", synchronize);
    window.addEventListener("popstate", synchronize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", synchronize);
      window.removeEventListener("popstate", synchronize);
    };
  }, [goTo]);

  useEffect(() => {
    document.documentElement.dataset.view = "presentation";
    return () => {
      delete document.documentElement.dataset.view;
    };
  }, []);

  useEffect(
    () => listenForNavigation(stage.current, { activeRef, panels, lockedUntil, goTo }),
    [activeRef, goTo, lockedUntil, panels, stage],
  );
  useEffect(
    () => () => {
      clearTimeout(finish.current);
      cancelAnimationFrame(lightFrame.current);
    },
    [],
  );
}

function pointerLight({ paused, lightFrame, shell }: SceneState) {
  const moveLight = (event: PointerEvent<HTMLDivElement>) => {
    if (paused || event.pointerType !== "mouse") return;
    const { clientX, clientY } = event;
    cancelAnimationFrame(lightFrame.current);
    lightFrame.current = requestAnimationFrame(() => {
      shell.current?.style.setProperty("--pointer-x", `${clientX}px`);
      shell.current?.style.setProperty("--pointer-y", `${clientY}px`);
      shell.current?.setAttribute("data-pointer", "true");
    });
  };
  return moveLight;
}

function scenePanels(items: ReactNode[], { panels, active, leaving }: SceneState) {
  return items.map((item, index) => (
    <div
      key={scenes[index].id}
      ref={(node) => {
        panels.current[index] = node;
      }}
      className="presentation-panel"
      data-scene={scenes[index].id}
      data-state={index === active ? "active" : index === leaving ? "leaving" : "hidden"}
      inert={index !== active}
      aria-hidden={index !== active}
      role="group"
      aria-roledescription="幻灯片"
      aria-label={`${index + 1} / ${scenes.length} ${scenes[index].title}`}
      tabIndex={-1}
    >
      <SceneMotion active={index === active}>{item}</SceneMotion>
    </div>
  ));
}

function SceneRail({ active, goTo }: { active: number; goTo: NavigateScene }) {
  return (
    <nav className="scene-rail" aria-label="章节导航">
      {scenes.map((scene, index) => (
        <button
          key={scene.id}
          type="button"
          aria-label={`前往第 ${index + 1} 页：${scene.title}`}
          aria-current={active === index ? "step" : undefined}
          onClick={() => goTo(index)}
        >
          <span className="scene-rail-label">{scene.title}</span>
          <span className="scene-rail-dot" />
        </button>
      ))}
    </nav>
  );
}

function SceneNotice({ active }: { active: number }) {
  return (
    <>
      {active === 0 && (
        <span className="presentation-scroll-hint">
          <ArrowDown size={12} />
          向下滚动，继续探索
        </span>
      )}
      <div
        className="sr-only"
        role="status"
        aria-live="polite"
      >{`第 ${active + 1} 页，共 ${scenes.length} 页。${scenes[active].title}`}</div>
    </>
  );
}

/** Vertical full-page stage with native inner scrolling for long scenes.
 * Persistent mounted slides preserve local demo state; inactive slides are inert. */
export function Presentation({ children }: { children: ReactNode }) {
  const items = Children.toArray(children);
  const state = useSceneState();
  const { active, leaving, direction, paused, shell, stage, lightFrame } = state;
  const goTo = useGoTo(state);
  useNavigation(state, goTo);
  const moveLight = pointerLight(state);
  return (
    <div
      ref={shell}
      className="presentation-shell"
      data-mode="deck"
      data-transitioning={leaving !== null && !paused ? "true" : "false"}
      data-direction={direction > 0 ? "forward" : "backward"}
      onPointerMove={moveLight}
      onPointerLeave={() => {
        cancelAnimationFrame(lightFrame.current);
        shell.current?.removeAttribute("data-pointer");
      }}
    >
      <div className="presentation-header">
        <SiteHeader activeScene={scenes[active].id} />
      </div>
      <span className="page-pointer-light" aria-hidden="true" />
      <main ref={stage} className="presentation-stage" aria-label="交集首页，上下滚动翻页">
        {scenePanels(items, state)}
      </main>
      <SceneRail active={active} goTo={goTo} />
      <SceneNotice active={active} />
    </div>
  );
}
