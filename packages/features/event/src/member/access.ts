import type { PublicEvent, MemberHome } from "@jiaoji/schema";

/** 本人报名和管理职责是两件事，兼任管理员的参加者两种入口都能用。 */
export function memberAccess(viewer: PublicEvent["viewer"]) {
  const participant = viewer?.role === "member" && viewer.state === "active" && !!viewer.event_id;
  const manager = viewer?.role === "organizer" || (participant && viewer.duties.includes("admin"));
  return { participant, manager };
}

export function earlyReview(home: MemberHome) {
  return !home.ended && home.recommend.state === "history" && home.recommend.via === "history";
}

export function assistantOpen(home: MemberHome) {
  return (
    !home.ended && !!(home.assistants?.activity || (home.assistants?.people && !earlyReview(home)))
  );
}
