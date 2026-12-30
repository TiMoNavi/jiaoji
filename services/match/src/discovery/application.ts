import { createHash } from "node:crypto";
import { MATCH_INTERNAL, type InternalApi } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { JournalRecord } from "../journal";
import {
  confirmAdmissions,
  confirmDelivery,
  contactFrame,
  readFrame,
  requireOpen,
  stale,
  type Frame,
} from "./access";
import { applicationSide, chooseTopics, material } from "./application-topics";
import { currentEvidence } from "./delivery";
import { gather, previous } from "./direction";
import type { DiscoveryOptions } from "./options";

type Query = Parameters<InternalApi<typeof MATCH_INTERNAL>["applicationFacts"]>[0];

async function original(options: DiscoveryOptions, query: Query) {
  const { user_id, event_id, target_id, recommendation_id } = query;
  if (
    !MATCH_INTERNAL.applicationFacts.input.safeParse(query).success ||
    target_id.toLowerCase() === user_id.toLowerCase()
  )
    throw stale();
  if (query.origin === "profile") return;
  if (!recommendation_id) throw stale();
  const row = await options.journal.read(user_id, event_id, recommendation_id);
  if (
    !row ||
    row.viewerId !== user_id ||
    row.eventId !== event_id ||
    row.targetId !== target_id ||
    row.recommendationId !== recommendation_id ||
    row.reaction === "skip" ||
    row.reaction === "known"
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

async function checkAvailability(options: DiscoveryOptions, target: string) {
  if (!options.reviewExposure)
    throw new AppError("unavailable", "暂时无法核对推荐设置，你可以自己写申请理由。");
  const allowed = await options.reviewExposure([target], +options.clock());
  if (!allowed.has(target)) throw stale();
}

async function checkRecord(options: DiscoveryOptions, frame: Frame, row: JournalRecord) {
  const [pool, excluded] = await Promise.all([
    gather(options, frame, row.surface),
    options.journal.excluded(frame.actor, frame.event.id, row.directionKey),
  ]);
  if (excluded.has(row.targetId)) throw stale();
  if (!currentEvidence(pool, row, await previous(options, pool, row))) throw stale();
}

function version(frame: Frame) {
  return [
    frame.actor,
    frame.admissionId,
    frame.viewer.pub_no,
    frame.viewer.consent_revision,
    frame.phaseId,
    frame.phaseVersion,
    frame.peopleVisibility,
  ];
}

async function readPair(options: DiscoveryOptions, query: Query, row?: JournalRecord) {
  const { user_id, event_id, target_id } = query;
  const frame = (actor: string, other: string) =>
    query.origin === "profile"
      ? contactFrame(options.sources, options.clock, actor, event_id, other)
      : readFrame(options.sources, options.clock, actor, event_id, [other]);
  const [sender, recipient] = await Promise.all([
    frame(user_id, target_id),
    frame(target_id, user_id),
  ]);
  const myProfile = forReader(recipient, sender);
  const theirProfile = forReader(sender, recipient);
  const [mine, theirs] = await Promise.all([
    applicationSide(options, recipient, myProfile),
    applicationSide(options, sender, theirProfile),
  ]);
  const selection = chooseTopics(mine, theirs);
  const source = [
    row?.recommendationId ?? "profile",
    event_id,
    row?.snapshot.revision,
    version(sender),
    version(recipient),
    mine,
    theirs,
    selection,
  ];
  const revision = createHash("sha256").update(JSON.stringify(source)).digest("hex");
  const topics = { revision, ...selection };
  return { sender, data: { ...material(mine, theirs, topics), revision, topics } };
}

export async function applicationFacts(options: DiscoveryOptions, query: Query) {
  const row = await original(options, query);
  const before = await readPair(options, query, row);
  await Promise.all([
    checkAvailability(options, query.target_id),
    row && checkRecord(options, before.sender, row),
  ]);
  // 排队期间双方都可能退场或收回引用授权。推荐卡来源还需核对本场是否继续开放找人。
  const latest = await readPair(options, query, row);
  if (before.data.revision !== latest.data.revision) throw stale();
  const confirm = row ? confirmDelivery : confirmAdmissions;
  await confirm(options.sources, latest.sender, [query.target_id]);
  return latest.data;
}
