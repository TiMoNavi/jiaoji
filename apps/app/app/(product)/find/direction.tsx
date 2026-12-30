import { Compass, UsersRound } from "lucide-react";
import { findBlock, Uuid, type MemberHome } from "@jiaoji/schema";
import type { Purpose } from "@/lib/assistant-session";

export type Home = Pick<
  MemberHome,
  | "event_id"
  | "ended"
  | "as_of"
  | "current_phase"
  | "phase_gap"
  | "recommend"
  | "slots"
  | "phases"
  | "entrances"
>;

export function entryOptions(query: Pick<URLSearchParams, "getAll">) {
  const events = query.getAll("event");
  const expected = events.length > 1 ? "" : events.at(0);
  return { expected };
}

export function profilePath(eventId: string) {
  return `/chat?from=find&event=${encodeURIComponent(eventId)}&via=talk`;
}

export function canFindForTeam(home: Home) {
  if (home.ended || home.entrances?.people === false) return false;
  return home.slots.some(({ kind, status, activity }) => {
    if (!findBlock(kind)?.provides.includes("teams") || !activity || activity.kind !== kind)
      return false;
    if (!("joined" in activity) || !activity.joined || !activity.can_find_teammates) return false;
    const active = ["available", "completed"];
    return (
      active.includes(status) &&
      active.includes(activity.status) &&
      (activity.remaining ?? 0) > 0 &&
      (!activity.closes_at || Date.parse(activity.closes_at) > Date.parse(home.as_of))
    );
  });
}

export function activeDirection(home?: Home | null) {
  if (
    !home ||
    home.entrances?.people === false ||
    home.phase_gap ||
    home.ended ||
    home.recommend.state !== "available"
  )
    return;
  return home.phases.find((phase) => phase.id === home.current_phase);
}

export function cuePhrases(home?: Home | null) {
  const goal = activeDirection(home)?.goal;
  return [
    ...(goal ? [`我想${goal}，可以找谁聊聊？`] : []),
    "想认识做过类似项目的人",
    "想找一个兴趣相同的伙伴",
    "我有个具体问题，想找人请教",
  ];
}

export function CurrentDirection({ eventId, home }: { eventId: string; home: Home }) {
  if (
    !Uuid.safeParse(eventId).success ||
    home.event_id !== eventId ||
    home.entrances?.people === false ||
    home.ended ||
    home.recommend.state !== "available"
  )
    return null;
  const phase = activeDirection(home);
  const discover = `/discover?event=${eventId}&via=`;
  return (
    <section className="find-direction" aria-label="本场找人">
      {phase && (
        <p>
          <span>{phase.label}</span>
          {phase.goal}
        </p>
      )}
      <nav aria-label="其他找人方式">
        <a href={discover + "discover"}>
          <Compass aria-hidden size={17} />
          看推荐
        </a>
        {canFindForTeam(home) && (
          <a href={discover + "team"}>
            <UsersRound aria-hidden size={17} />
            为队伍找人
          </a>
        )}
      </nav>
    </section>
  );
}

export type Venue = MemberHome;
type Gates = Pick<
  Venue,
  "ended" | "profile" | "recommend" | "slots" | "phases" | "assistants" | "entrances"
>;
/** 已发布且可找人时，同一授权同时提供日程和推荐。旧链接不能指定或提升权限。 */
export function assistantPurpose(home: Gates, ended = false): Purpose {
  if (home.ended || ended) return "activity";
  if (availability(home, "people") === "open") return "people";
  return availability(home, "activity") === "open" ? "activity" : "people";
}

export function availability(home: Gates | null | undefined, purpose: Purpose, ended = false) {
  if (home === undefined) return "checking";
  if (!home || typeof home.ended !== "boolean") return "unknown";
  if (purpose === "people" && home.entrances?.people === false) return "closed";
  if (home.ended || ended) {
    if (
      purpose === "people" &&
      (home.profile?.state !== "published" ||
        !["available", "history"].includes(home.recommend?.state))
    )
      return "closed";
    return purpose === "people" ? "recommendations" : "history";
  }
  const enabled = home.assistants?.[purpose];
  if (typeof enabled !== "boolean") return "unknown";
  if (purpose === "activity") return enabled ? "open" : "closed";
  const recommendation = home.recommend?.state;
  const ownHidden = home.entrances?.profile === false;
  if (ownHidden && recommendation === "locked") return "closed";
  const state =
    ownHidden && home.profile?.state === "unavailable" && recommendation === "available" && enabled
      ? "published"
      : home.profile?.state;
  if (state === "empty" || state === "draft") {
    if (recommendation !== "locked") return "unknown";
    // 旧首页未区分对话开关与未发布。只给本人补画像的入口，发布后仍须重新验权。
    return home.assistants?.people_enabled === false ? "closed" : "locked";
  }
  if (state !== "published" || recommendation === "unavailable") return "unknown";
  if (!enabled) return "closed";
  if (!Array.isArray(home.slots) || !Array.isArray(home.phases)) return "unknown";
  if (recommendation === "history") return "recommendations";
  return recommendation === "available" ? "open" : "unknown";
}

export function nextCheck(home: Pick<Venue, "slots" | "as_of" | "next_phase_at" | "poster">) {
  const deadlines = Array.isArray(home.slots)
    ? home.slots
        .filter((slot) => findBlock(slot.kind)?.provides.includes("teams"))
        .map((slot) => slot.activity?.closes_at)
    : [];
  const now = Date.parse(home.as_of);
  const times = [home.next_phase_at, ...deadlines, home.poster?.ends_at]
    .map((time) => (time ? Date.parse(time) - now : NaN))
    .filter((diff) => diff > 0 && diff < 2_147_483_000);
  if (times.length) return Math.min(...times);
}
