import { PlanetPeople, type DiscoveryPerson, type PlanetPerson } from "@jiaoji/schema";
import { isPlanetRecord, planetKey, planetRoster, requireOpen, type Frame } from "./access";
import { again, currentEvidence, deliver, stillVisible } from "./delivery";
import { discovery, gather } from "./direction";
import type { DiscoveryOptions } from "./options";
import { pagesFor, personView } from "./person";
import { choose } from "./ranking";

type Roster = Awaited<ReturnType<typeof planetRoster>>;
function result(frame: Roster, items: PlanetPerson[] = [], paused = false) {
  return PlanetPeople.parse({ event_id: frame.event.id, visible: frame.visible, items, paused });
}

type View = Pick<DiscoveryPerson, "id" | "display_name" | "card">;
function member(view: View, recommendation_id: string, event: string): PlanetPerson {
  const { id, display_name, card } = view;
  const src = card?.avatar?.src;
  // 不透传图片说明、个人草稿地址和其他场次的照片链接。
  if (src && (src.startsWith("/api/avatars/") || src.endsWith("?event_id=" + event)))
    return { id, display_name, recommendation_id, avatar: { src, alt: "" } };
  return { id, display_name, recommendation_id };
}

async function recheck(options: DiscoveryOptions, frame: Roster, requested: string[]) {
  const recent = await options.journal.recent(frame.actor, frame.event.id, frame.admissionId);
  const byId = new Map(recent.map((row) => [row.recommendationId, row]));
  const rows = requested.flatMap((id) => {
    const row = byId.get(id);
    return row && isPlanetRecord(row) && stillVisible(frame, row) ? [row] : [];
  });
  if (!rows.length) return result(frame);
  const ids = rows.map((row) => row.targetId);
  const pages = await pagesFor(options, frame, ids);
  const latest = await planetRoster(options, await again(options, frame, ids), ids);
  if (!latest.visible) return result(latest);
  const pool = await gather(options, latest);
  const search = { ...discovery(pool, {}), key: planetKey(latest) };
  const items = rows.flatMap((row) => {
    const id = row.targetId;
    if (!currentEvidence(pool, row, search)) return [];
    const view = personView(frame, latest, id, pages.get(id));
    return view ? [member(view, row.recommendationId, frame.event.id)] : [];
  });
  return result(latest, items);
}

export async function planet(options: DiscoveryOptions, frame: Frame, review?: string[]) {
  requireOpen(frame);
  const allowed = await planetRoster(options, frame);
  if (!allowed.visible) return result(allowed);
  // 回到前台、停留复核和打开详情只能重看原推荐，不能再申请一批曝光。
  if (review) return recheck(options, allowed, review);
  const key = planetKey(frame);
  const hidden = await options.journal.excluded(frame.actor, frame.event.id, key);
  for (const id of hidden) allowed.people.delete(id);
  const pool = await gather(options, allowed);
  const search = discovery(pool, {});
  const { selected, paused } = await choose(options, pool, search, 24);
  let latest = allowed;
  const people = await deliver(options, allowed, { ...search, key }, selected, async (current) => {
    latest = await planetRoster(options, current, [...current.people.keys()]);
    return latest;
  });
  const items = people.map((person) => member(person, person.recommendation_id, frame.event.id));
  return result(latest, items, paused);
}
