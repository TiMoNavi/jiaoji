import { useEffect, useRef, type PointerEvent } from "react";
import { swipeSide, type Gesture } from "./deck-state";

type Drag = { id: number; x: number; y: number; time: number };
type Slide = (side: Gesture) => void;
type CardPointer = PointerEvent<HTMLButtonElement>;

function paint(button: HTMLButtonElement, dx: number) {
  const host = button.parentElement!;
  host.toggleAttribute("data-moving", dx !== 0);
  host.style.setProperty("--shift", dx + "px");
  host.style.setProperty("--angle", dx / 22 + "deg");
  host.style.setProperty("--accept", String(Math.min(1, Math.max(0, dx / 90))));
  host.style.setProperty("--skip", String(Math.min(1, Math.max(0, -dx / 90))));
}

function useKeys(enabled: boolean, act: Slide) {
  useEffect(() => {
    if (!enabled) return;
    function key(e: KeyboardEvent) {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      if (
        e.defaultPrevented ||
        e.repeat ||
        e.isComposing ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey
      )
        return;
      if (document.querySelector("dialog[open]")) return;
      if (
        e.target instanceof Element &&
        e.target.closest(
          "input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox]",
        )
      )
        return;
      e.preventDefault();
      act(e.key === "ArrowRight" ? "want" : "skip");
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [enabled, act]);
}

function shift(e: CardPointer, start: Drag) {
  const dx = e.clientX - start.x,
    dy = e.clientY - start.y;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return false;
  paint(e.currentTarget, Math.abs(dx) > Math.abs(dy) ? dx : 0);
  return true;
}

export function useGesture(enabled: boolean, act: Slide, open: () => void) {
  const drag = useRef<Drag | null>(null);
  const moved = useRef(false);
  useKeys(enabled, act);
  function down(e: CardPointer) {
    if (!enabled || !e.isPrimary || e.button !== 0) return;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp };
    moved.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function finish(e: CardPointer) {
    const start = drag.current;
    if (start?.id !== e.pointerId) return;
    drag.current = null;
    paint(e.currentTarget, 0);
    if (!enabled || e.type !== "pointerup") {
      moved.current = true;
      return;
    }
    const side = swipeSide(e.clientX - start.x, e.clientY - start.y, e.timeStamp - start.time);
    if (side) {
      moved.current = true;
      act(side);
    }
  }
  return {
    onPointerDown: down,
    onPointerMove: (e: CardPointer) => {
      const start = drag.current;
      if (enabled && start?.id === e.pointerId && shift(e, start)) moved.current = true;
    },
    onPointerCancel: finish,
    onPointerUp: finish,
    onLostPointerCapture: finish,
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
      if (!e.detail || !moved.current) open();
    },
  };
}
