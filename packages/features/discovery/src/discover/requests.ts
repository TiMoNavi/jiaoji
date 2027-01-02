import { api, ApiFailure } from "@jiaoji/api-client";
import {
  DiscoveryFeed,
  DiscoveryReaction,
  ExposurePreferences,
  PersonDetail,
  type DiscoveryPerson,
  type MemberHome,
  type SetExposurePreferences,
} from "@jiaoji/schema";

export const changed = () => new ApiFailure("conflict", "本场情况有变化，请刷新后重新查看。");
type Snapshot = Pick<MemberHome, "event_id" | "current_phase" | "phase_version" | "ended">;
export function validatedFeed(home: Snapshot, raw: unknown) {
  const result = DiscoveryFeed.safeParse(raw);
  if (!result.success) throw changed();
  const feed = result.data;
  if (
    feed.event_id !== home.event_id ||
    feed.phase_id !== home.current_phase ||
    feed.phase_version !== home.phase_version ||
    feed.ended !== home.ended
  )
    throw changed();
  const seen = new Set<string>();
  for (const item of feed.items) {
    if (item.kind === "person" && feed.ended !== (item.person.kind === "review")) throw changed();
    const key =
      item.kind === "person" ? item.person.id : item.kind + item.activity_id + item.target_id;
    if (seen.has(key)) throw changed();
    seen.add(key);
  }
  return feed;
}

export async function detailFor(event: string, person: DiscoveryPerson, signal?: AbortSignal) {
  const source = new URLSearchParams({
    event_id: event,
    recommendation_id: person.recommendation_id,
  });
  const limit = AbortSignal.timeout(15_000);
  const result = await api<unknown>(
    "/match/people/" + person.id + "?" + source,
    "GET",
    undefined,
    signal ? AbortSignal.any([signal, limit]) : limit,
  );
  const detail = PersonDetail.safeParse(result);
  if (
    !detail.success ||
    detail.data.brief.id !== person.id ||
    detail.data.brief.recommendation_id !== person.recommendation_id ||
    detail.data.brief.reason !== person.reason
  )
    throw changed();
  return detail.data;
}
export type Reaction = DiscoveryReaction["reaction"];
export async function reactTo(event: string, person: DiscoveryPerson, reaction: Reaction) {
  const path =
    "/match/events/" + event + "/recommendations/" + person.recommendation_id + "/reaction";
  const result = await api<unknown>(path, "POST", { reaction }, AbortSignal.timeout(15_000));
  const answer = DiscoveryReaction.safeParse(result);
  if (!answer.success || answer.data.reaction !== reaction) throw changed();
}

export async function preferences(update?: SetExposurePreferences, signal?: AbortSignal) {
  const limit = AbortSignal.timeout(15_000);
  const result = await api<unknown>(
    "/match/exposure",
    update ? "PUT" : "GET",
    update,
    signal ? AbortSignal.any([signal, limit]) : limit,
  );
  const checked = ExposurePreferences.safeParse(result);
  if (!checked.success) throw new Error("暂时无法确认打扰设置，请稍后重试。");
  return checked.data;
}
