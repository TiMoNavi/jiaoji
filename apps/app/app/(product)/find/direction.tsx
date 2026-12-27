import { Compass, UsersRound } from "lucide-react";
import { Uuid, type MemberHome } from "@jiaoji/schema";
import type { Purpose } from "@/lib/assistant-session";

export type Home = Pick<
  MemberHome,
  "event_id" | "ended" | "as_of" | "current_phase" | "phase_gap" | "recommend" | "slots" | "phases"
>;

export function entryOptions(query: Pick<URLSearchParams, "getAll">) {
  const events = query.getAll("event");
  const modes = query.getAll("mode");
  const expected = events.length > 1 ? "" : events.at(0);
  const purpose: Purpose = modes.length === 1 && modes[0] === "activity" ? "activity" : "people";
  return { purpose, expected };
}

export function switchPath(purpose: Purpose, eventId?: string) {
  const params = new URLSearchParams();
  if (eventId) params.set("event", eventId);
  if (purpose === "people") params.set("mode", "activity");
  return params.size ? "/find?" + params : "/find";
}

export function profilePath(eventId: string) {
  return `/chat?from=find&event=${encodeURIComponent(eventId)}&via=talk`;
}

export function canFindForTeam(home: Home) {
  const slot = home.slots.find((item) => item.kind === "team");
  const team = slot?.activity;
  if (team?.kind !== "team" || !team.joined || !team.can_find_teammates || !slot) return false;
  const active = ["available", "completed"];
  return (
    active.includes(slot.status) &&
    active.includes(team.status) &&
    (team.remaining ?? 0) > 0 &&
    (!team.closes_at || Date.parse(team.closes_at) > Date.parse(home.as_of))
  );
}

export function activeDirection(home?: Home | null) {
  if (!home || home.phase_gap || home.ended || home.recommend.state !== "available") return;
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
type Gates = Pick<Venue, "ended" | "profile" | "recommend" | "slots" | "phases" | "assistants">;
export function availability(home: Gates | null | undefined, purpose: Purpose, ended = false) {
  if (home === undefined) return "checking";
  if (!home || typeof home.ended !== "boolean") return "unknown";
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
  const state = home.profile?.state;
  const recommendation = home.recommend?.state;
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
  const team = Array.isArray(home.slots)
    ? home.slots.find((slot) => slot.kind === "team")?.activity
    : undefined;
  const now = Date.parse(home.as_of);
  const times = [home.next_phase_at, team?.closes_at, home.poster?.ends_at]
    .map((time) => (time ? Date.parse(time) - now : NaN))
    .filter((diff) => diff > 0 && diff < 2_147_483_000);
  if (times.length) return Math.min(...times);
}
