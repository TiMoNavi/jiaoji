import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Search } from "lucide-react";
import { Cloud } from "@jiaoji/web-kit/sky";
import { holdDuration } from "./cloud-question";

type Press = { id: number; timer: number };
function useHold(onHold: () => void) {
  const press = useRef<Press | null>(null);
  const suppress = useRef(false);
  const [holding, show] = useState(false);
  function stop(cancel = false) {
    if (!press.current) return;
    window.clearTimeout(press.current.timer);
    press.current = null;
    suppress.current = cancel;
    show(false);
  }
  useEffect(() => {
    const cancel = () => stop(true);
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("blur", cancel);
      if (press.current) window.clearTimeout(press.current.timer);
    };
  }, []);
  function start(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || !event.isPrimary || press.current) return;
    suppress.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
    show(true);
    const timer = window.setTimeout(() => {
      stop(true);
      onHold();
    }, holdDuration);
    press.current = { id: event.pointerId, timer };
  }
  return { holding, suppress, press, start, stop };
}

function outside(event: PointerEvent<HTMLButtonElement>) {
  const { top, left, right, bottom } = event.currentTarget.getBoundingClientRect();
  const { clientX: x, clientY: y } = event;
  return x < left || x > right || y < top || y > bottom;
}

type ButtonProps = { onTap: () => void; onHold: () => void; disabled?: boolean };

export function CloudButton({ onTap, onHold, disabled }: ButtonProps) {
  const { holding, suppress, press, start, stop } = useHold(onHold);
  const ours = (event: PointerEvent<HTMLButtonElement>) => event.pointerId === press.current?.id;
  return (
    <button
      className="jd-cloud-button"
      type="button"
      disabled={disabled}
      aria-label="点一下问这个人，长按进星球找人"
      onPointerDown={start}
      onPointerUp={(event) => ours(event) && stop(outside(event))}
      onPointerMove={(event) => ours(event) && outside(event) && stop(true)}
      onPointerCancel={(event) => ours(event) && stop(true)}
      onLostPointerCapture={(event) => ours(event) && stop(true)}
      onContextMenu={(event) => event.preventDefault()}
      onClick={(event) => {
        if (!suppress.current || event.detail === 0) onTap();
      }}
    >
      <Cloud pose="find" className="jd-cloud-icon" />
      <Search className="jd-cloud-fallback" size={22} aria-hidden />
      <svg viewBox="0 0 62 62" className="jd-cloud-ring" aria-hidden>
        <circle
          cx="31"
          cy="31"
          r="29"
          pathLength="100"
          style={{ animationDuration: holdDuration + "ms" }}
          data-holding={holding}
        />
      </svg>
    </button>
  );
}
