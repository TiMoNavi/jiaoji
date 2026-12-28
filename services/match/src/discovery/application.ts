import { createHash } from "node:crypto";
import type { InternalApi, MATCH_INTERNAL, ProfileCandidate } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { authorized } from "../evidence/authorization";
import type { JournalRecord } from "../journal";
import { matchContext } from "../types";
import { modelFact } from "../verify";
import { readFrame, requireOpen, stale, type Frame } from "./access";
import { currentEvidence } from "./delivery";
import { gather, previous } from "./direction";
import type { DiscoveryOptions } from "./options";

type Query = Parameters<InternalApi<typeof MATCH_INTERNAL>["applicationFacts"]>[0];

async function original(options: DiscoveryOptions, query: Query) {
  const { user_id, event_id, target_id, recommendation_id } = query;
  const row = await options.journal.read(user_id, event_id, recommendation_id);
  if (
    !row ||
    row.viewerId !== user_id ||
    row.eventId !== event_id ||
    row.targetId !== target_id ||
    row.recommendationId !== recommendation_id ||
    row.reaction === "skip" ||
    row.reaction === "known" ||
    target_id === user_id
  )
    throw stale();
  return row;
}

// 本人可见的内容可能更多。只能取对方作为读者拿到的版本，且必须是同一次入场和授权。
function forReader(reader: Frame, author: Frame) {
  requireOpen(reader);
  const person = reader.people.get(author.actor);
  if (
    !reader.consented ||
    reader.event.id !== author.event.id ||
    reader.phaseId !== author.phaseId ||
    reader.phaseVersion !== author.phaseVersion ||
    reader.admissions.get(author.actor) !== author.admissionId ||
    !person ||
    person.pub_no !== author.viewer.pub_no ||
    person.consent_revision !== author.viewer.consent_revision
  )
    throw stale();
  return person;
}

function facts(frame: Frame, person: ProfileCandidate) {
  const context = matchContext(frame.event);
  const lines = new Map<
    string,
    Pick<(typeof person.rank)[number], "id" | "role" | "block" | "category">
  >();
  for (const fact of authorized(person).quotable.sort((a, b) => a.id.localeCompare(b.id))) {
    const allowed = modelFact(fact, context);
    if (!allowed || allowed.text !== fact.text || allowed.text.length > 500) continue;
    if (!lines.has(allowed.text)) {
      const { id, role, block, category } = fact;
      lines.set(allowed.text, { id, role, block, category });
    }
    if (lines.size === 12) break;
  }
  if (!lines.size)
    throw new AppError("conflict", "暂时没有双方都能引用的资料，你可以自己写申请理由。");
  return lines;
}

async function checkRecord(options: DiscoveryOptions, frame: Frame, row: JournalRecord) {
  if (!options.reviewExposure)
    throw new AppError("unavailable", "暂时无法核对推荐设置，你可以自己写申请理由。");
  const [pool, excluded, allowed] = await Promise.all([
    gather(options, frame, row.surface),
    options.journal.excluded(frame.actor, frame.event.id, row.directionKey),
    options.reviewExposure([row.targetId], +options.clock()),
  ]);
  if (excluded.has(row.targetId) || !allowed.has(row.targetId)) throw stale();
  if (!currentEvidence(pool, row, await previous(options, pool, row))) throw stale();
}

function version(frame: Frame) {
  return [
    frame.admissionId,
    frame.viewer.pub_no,
    frame.viewer.consent_revision,
    frame.phaseId,
    frame.phaseVersion,
    frame.peopleVisibility,
  ];
}

async function readPair(options: DiscoveryOptions, query: Query, row: JournalRecord) {
  const { user_id, event_id, target_id } = query;
  const [sender, recipient] = await Promise.all([
    readFrame(options.sources, options.clock, user_id, event_id, [target_id]),
    readFrame(options.sources, options.clock, target_id, event_id, [user_id]),
  ]);
  const myProfile = forReader(recipient, sender);
  const theirProfile = forReader(sender, recipient);
  const mine = facts(recipient, myProfile);
  const theirs = facts(sender, theirProfile);
  const source = [
    row.recommendationId,
    event_id,
    row.snapshot.revision,
    version(sender),
    version(recipient),
    [...mine],
    [...theirs],
  ];
  const revision = createHash("sha256").update(JSON.stringify(source)).digest("hex");
  return { sender, data: { mine: [...mine.keys()], theirs: [...theirs.keys()], revision } };
}

export async function applicationFacts(options: DiscoveryOptions, query: Query) {
  const row = await original(options, query);
  const before = await readPair(options, query, row);
  await checkRecord(options, before.sender, row);
  // 排队期间任一方可能退场或收回引用授权。最后一次双向读取后不再等待其他服务。
  const latest = await readPair(options, query, row);
  if (before.data.revision !== latest.data.revision) throw stale();
  return latest.data;
}
