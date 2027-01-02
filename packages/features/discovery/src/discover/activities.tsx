import { ArrowUpRight, CalendarDays, ClipboardCheck, Layers, Users } from "lucide-react";
import type { DiscoveryActivityCard } from "@jiaoji/schema";
import { labels } from "./route";
import type { Ready } from "./load";

const panels = { project: "board", team: "team", session: "schedule", task: "tasks" };
const actions = { project: "查看项目", team: "查看招募", session: "查看日程", task: "查看任务" };
const icons = { project: Layers, team: Users, session: CalendarDays, task: ClipboardCheck };
export function enabled(page: Ready, kind: DiscoveryActivityCard["kind"]) {
  return page.home.slots.some(
    (slot) =>
      slot.kind === panels[kind] && !["closed", "unavailable", "blocked"].includes(slot.status),
  );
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
function context(card: DiscoveryActivityCard, timeZone: string) {
  if (card.kind === "team")
    return [card.recruiting, card.gaps.length ? "招募方向 · " + card.gaps.join(" · ") : ""];
  if (card.kind === "project") return [card.team_name, card.summary, card.gaps.join(" · ")];
  if (card.kind === "session")
    return [
      [
        card.when === "current" ? "进行中" : "即将开始",
        sessionTime(card.starts_at, timeZone),
        card.favorite ? "已收藏" : "",
      ]
        .filter(Boolean)
        .join(" · "),
      [card.track, card.location, card.speaker].filter(Boolean).join(" · "),
    ];
  return [
    card.description,
    { self: "自行完成", code: "输入口令", organizer: "请工作人员确认" }[card.verify],
  ];
}

export function ActivityCard({ card, page }: { card: DiscoveryActivityCard; page: Ready }) {
  const { kind } = card;
  const Icon = icons[kind];
  const panel = panels[kind];
  const href =
    page.back === "/events"
      ? page.back
      : page.back + "?activity=" + card.activity_id + "&target=" + card.target_id + "#" + panel;
  return (
    <article className="jd-card jd-activity" data-kind={kind}>
      <a href={href}>
        <span className="jd-who">
          <span className="jd-badge">
            <Icon aria-hidden size={23} />
          </span>
          <b>{labels[kind]}</b>
          {card.kind === "team" && <span className="jd-remaining">还差 {card.remaining} 人</span>}
        </span>
        <strong>{card.title}</strong>
        {context(card, page.home.time_zone).map(
          (value, index) => value && <span key={index}>{value}</span>,
        )}
        <span className="jd-to-activity">
          <span className="jd-more">
            {page.back === "/events" ? "我的活动" : actions[kind]} <ArrowUpRight size={17} />
          </span>
        </span>
      </a>
    </article>
  );
}
