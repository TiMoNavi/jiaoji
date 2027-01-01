import { blockProp, PropIcon } from "@jiaoji/web-kit/sky";
import { ArrowUpRight, CalendarDays, ClipboardCheck, Layers, Users } from "lucide-react";
import { findBlock, type DiscoveryActivityCard } from "@jiaoji/schema";
import { labels } from "./route";
import { goBack } from "./entry";
import { availableSource, sourceSlot, sourceId } from "./choices";
import type { Ready } from "./load";

export function enabled(page: Ready, kind: DiscoveryActivityCard["kind"], id?: string) {
  return !!sourceSlot(page.home, kind, id);
}

export function upcomingSession({ home }: Ready) {
  const list = home.slots.filter((slot) => {
    const block = findBlock(slot.kind);
    return (
      block?.provides.includes("sessions") && block.recommendation.length && availableSource(slot)
    );
  });
  const schedule = home.schedule;
  const focus =
    schedule?.mode === "current"
      ? schedule.current
      : schedule?.mode === "upcoming"
        ? schedule.upcoming[0]
        : schedule?.mode === "break"
          ? schedule.next
          : schedule?.mode === "recap"
            ? schedule.previous
            : undefined;
  return focus ? list.find((slot) => sourceId(slot) === focus.activity_id) : list[0];
}

function sessionTime(iso: string, timeZone: string) {
  try {
    return new Date(iso).toLocaleString("zh-CN", {
      timeZone,
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  } catch {
    return new Date(iso).toLocaleString("zh-CN");
  }
}

function describe(card: DiscoveryActivityCard, timeZone: string) {
  if ("recruiting" in card)
    return {
      Icon: Users,
      action: "查看招募",
      detail: [card.recruiting, card.gaps.length ? "招募方向 · " + card.gaps.join(" · ") : ""],
    };
  if ("summary" in card)
    return {
      Icon: Layers,
      action: "查看项目",
      detail: [card.team_name, card.summary, card.gaps.join(" · ")],
    };
  if ("starts_at" in card)
    return {
      Icon: CalendarDays,
      action: "查看日程",
      detail: [
        [
          card.when === "current" ? "进行中" : "即将开始",
          sessionTime(card.starts_at, timeZone),
          card.favorite ? "已收藏" : "",
        ]
          .filter(Boolean)
          .join(" · "),
        [card.track, card.location, card.speaker].filter(Boolean).join(" · "),
      ],
    };
  return {
    Icon: ClipboardCheck,
    action: "查看任务",
    detail: [
      card.description,
      { self: "自行完成", code: "输入口令", organizer: "请工作人员确认" }[card.verify],
    ],
  };
}

export function ActivityCard({ card, page }: { card: DiscoveryActivityCard; page: Ready }) {
  const slot = sourceSlot(page.home, card.kind, card.activity_id);
  if (!slot) return null;
  const { Icon, action, detail } = describe(card, page.home.time_zone);
  const href = goBack(page.back, slot, card.activity_id, card.target_id);
  return (
    <article className="jd-card jd-activity" data-kind={card.kind}>
      <a href={href}>
        <span className="jd-who">
          <span className="jd-badge">
            {slot.icon && slot.icon !== findBlock(slot.kind)?.icon ? (
              <svg viewBox="0 0 24 24" className="jd-custom-glyph" aria-hidden>
                <path d={slot.icon} />
              </svg>
            ) : (
              <>
                <Icon aria-hidden size={23} />
                <PropIcon name={blockProp(slot.kind)} />
              </>
            )}
          </span>
          <b>{labels[card.kind]}</b>
          {"remaining" in card && <span className="jd-remaining">还差 {card.remaining} 人</span>}
        </span>
        <strong>{card.title}</strong>
        {detail.map((value, index) => value && <span key={index}>{value}</span>)}
        <span className="jd-to-activity">
          <span className="jd-more">
            {page.back === "/events" ? "我的活动" : action} <ArrowUpRight size={17} />
          </span>
        </span>
      </a>
    </article>
  );
}
