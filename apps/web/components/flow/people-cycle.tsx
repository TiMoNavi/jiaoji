"use client";

import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import type { Match } from "./answer";
import { Avatar } from "./match-card";

/*
 * 卡片流：一次展开一个人，上下各露出一条；过几秒自己往下翻，指上去就停。
 * 结构和动效改自 AffectUI 的 Agent Issue Stack（clean 样式的 cycle 排法）。
 */

const FULL = 172;
const STRIP = 46;
const GAP = 8;
const SLOT_TOP = {
  above: -22,
  top: 0,
  open: STRIP + GAP,
  bottom: STRIP + GAP * 2 + FULL,
  below: STRIP + GAP * 2 + FULL + 22,
};
type Slot = keyof typeof SLOT_TOP;

/** rel：排在展开那张后面第几个 */
function slotOf(rel: number, n: number): Slot {
  if (rel === 0) return "open";
  if (rel === 1) return "top";
  if (n >= 4 && rel === n - 1) return "bottom";
  if (n >= 3 && rel === (n >= 4 ? n - 2 : n - 1)) return "below";
  return "above";
}

export function PeopleCycle({
  people,
  onOpen,
}: {
  people: Match[];
  onOpen: (match: Match) => void;
}) {
  const n = people.length;
  const [front, setFront] = useState(0);
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (held || n < 2 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setTimeout(() => setFront((f) => (f + 1) % n), 3600);
    return () => window.clearTimeout(timer);
  }, [front, held, n]);

  const height = n === 1 ? FULL : n >= 4 ? SLOT_TOP.bottom + STRIP : SLOT_TOP.open + FULL;

  return (
    <div
      className="tp-cycle"
      style={{ height }}
      role="region"
      aria-roledescription="轮播"
      aria-label={`推荐的 ${n} 个人`}
      onPointerEnter={(e) => e.pointerType === "mouse" && setHeld(true)}
      onPointerLeave={(e) => e.pointerType === "mouse" && setHeld(false)}
      onPointerDown={() => setHeld(true)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      {people.map((match, i) => {
        const { data, why } = match;
        const slot = n === 1 ? "open" : slotOf((i - front + n) % n, n);
        const open = slot === "open";
        return (
          <article
            key={data.id}
            className="tp-cycle-card"
            data-slot={slot}
            style={{ top: n === 1 ? 0 : SLOT_TOP[slot] }}
            aria-hidden={slot === "above" || slot === "below" || undefined}
          >
            <button
              type="button"
              className="tp-cycle-strip"
              tabIndex={slot === "top" || slot === "bottom" ? 0 : -1}
              onClick={() => setFront(i)}
            >
              <Avatar data={data} size={28} />
              <b>{data.name}</b>
              <span>{why}</span>
            </button>
            <button
              type="button"
              className="tp-cycle-full"
              tabIndex={open ? 0 : -1}
              onClick={() => onOpen(match)}
              aria-label={`${data.name}：${why}，看完整画像`}
            >
              <span className="tp-cycle-head">
                <Avatar data={data} size={36} />
                <span>
                  <b>{data.name}</b>
                  <small>{data.role}</small>
                </span>
                <em>
                  {i + 1} / {n}
                </em>
              </span>
              <strong>{why}</strong>
              {data.story && (
                <span className="tp-cycle-text">
                  在做「{data.story.title}」。{data.story.text}
                </span>
              )}
              <span className="tp-cycle-foot">
                <span>{data.tags.join(" · ")}</span>
                <i>
                  看画像
                  <ArrowRight aria-hidden />
                </i>
              </span>
            </button>
          </article>
        );
      })}
    </div>
  );
}
