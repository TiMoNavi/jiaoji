import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { eq } from "drizzle-orm";
import type { Redis } from "ioredis";
import { vi } from "vitest";
import {
  feedbackTotals,
  meetingFeedback,
  modelCalls,
  needs,
  needTotals,
  recommendationLog,
  sharingFeedback,
} from "../../src/db";
import { createJournal, directionKey } from "../../src/journal/index";
import { createMatchRetention, type RetentionSources } from "../../src/retention/index";

export const ended = "2027-01-01T00:00:00.000Z";
export const due = Date.parse(ended) + 30 * 86_400_000;
export const item = (id: string) => ({ event_id: id, ends_at: ended });

function markerStore(values: Map<string, string>) {
  return {
    async get(key: string) {
      return values.get(key) ?? null;
    },
    async del(key: string) {
      return values.delete(key) ? 1 : 0;
    },
    async set(key: string, value: string) {
      if (values.has(key)) return null;
      values.set(key, value);
      return "OK";
    },
    async eval(_script: string, _count: number, key: string, lease: string, completed: string) {
      if (values.get(key) !== lease) return 0;
      if (completed) values.set(key, completed);
      else values.delete(key);
      return 1;
    },
  };
}

function stream() {
  const values = new Map<string, string>();
  const entries: [string, string[]][] = [];
  const acknowledge = vi.fn(async () => 1);
  const redis = {
    ...markerStore(values),
    async xgroup() {
      return "OK";
    },
    async xautoclaim() {
      return ["0-0", []];
    },
    async xreadgroup() {
      return [["stream", entries.splice(0)]];
    },
    async xpending() {
      return [];
    },
    xack: acknowledge,
  } as unknown as Redis;
  const queue = (topic: string, payload: object, id: string = randomUUID()) => {
    entries.push([
      id,
      ["id", id, "topic", topic, "key", "fixture", "payload", JSON.stringify(payload)],
    ]);
  };
  return { redis, queue, acknowledge, values };
}

function source(events: string[]) {
  const gates = new Map(events.map((id) => [id, { id, status: "published", ends_at: ended }]));
  const deleting = new Set<string>();
  const state = { now: due };
  const sources: RetentionSources = {
    identity: {
      cards: async ({ ids }) => ({ cards: ids.map((id) => ({ id, status: "active" })) }),
      isDeleting: async ({ user_id }) => ({ deleting: deleting.has(user_id) }),
    },
    events: {
      gates: async ({ event_ids }) => ({ events: event_ids.flatMap((id) => gates.get(id) ?? []) }),
      retentionDue: async () => ({ items: events.map(item), next_cursor: null }),
    },
    signups: { roster: async () => ({ members: [] }), standing: async () => ({ standing: null }) },
    activities: { attendance: async () => ({ enabled: false, user_ids: [] }) },
    contact: {
      meetingSource: async () => {
        throw Error("不得读取联系");
      },
    },
    profiles: {
      publishedAt: async () => {
        throw Error("不得读取画像");
      },
    },
    rosters: { cleanup: async () => ({ cleaned: true }) },
  };
  const cleanup = vi.spyOn(sources.rosters, "cleanup");
  const attendance = vi.spyOn(sources.activities, "attendance");
  return { sources, state, cleanup, attendance, deleting, gates };
}

export function scenario(db: Db, count = 1) {
  const events = Array.from({ length: count }, () => String(randomUUID())).sort();
  const rpc = source(events);
  const bus = stream();
  const eraseEvent = vi.fn(async (_id: string) => {});
  const eraseUser = vi.fn(async (_id: string) => {});
  const instance = (redis = bus.redis) =>
    createMatchRetention(
      db,
      rpc.sources,
      { redis, eraseUser, eraseEvent },
      () => new Date(rpc.state.now),
    );
  return {
    ...rpc,
    ...bus,
    instance,
    events,
    first: events[0]!,
    eraseEvent,
    eraseUser,
    ...instance(),
  };
}

export async function seed(
  db: Db,
  eventId: string,
  userId: string = randomUUID(),
  targetId: string = randomUUID(),
) {
  const admissionId = randomUUID(),
    journal = createJournal(db);
  const owner = { eventId, userId, admissionId };
  await db.insert(needs).values({
    ...owner,
    requestId: randomUUID(),
    text: "虚构的拍摄搭档需求",
    visibility: "recommendation_only",
  });
  await db
    .insert(meetingFeedback)
    .values({ ...owner, grantId: randomUUID(), recommended: true, answer: "helpful" });
  await db.insert(sharingFeedback).values({ ...owner, saved: true });
  await addJournal(journal, owner, targetId);
  return owner;
}

async function addJournal(
  journal: ReturnType<typeof createJournal>,
  owner: { eventId: string; userId: string; admissionId: string },
  targetId: string,
) {
  const { userId, eventId, admissionId } = owner;
  await journal.recordUsage({ userId, eventId });
  await journal.save([
    {
      eventId,
      viewerId: userId,
      targetId,
      viewerAdmissionId: admissionId,
      targetAdmissionId: randomUUID(),
      surface: "dialogue",
      sessionId: randomUUID(),
      phaseId: null,
      phaseVersion: 2,
      directionKey: directionKey("展映"),
      snapshot: {
        eventId,
        viewer: { user_id: userId, pub_no: 1, needs: [] },
        candidate: { user_id: targetId, pub_no: 1, needs: [] },
        revision: directionKey(2),
      },
    },
  ]);
}

export async function rows(db: Db, id: string) {
  return {
    needs: (await db.select().from(needs).where(eq(needs.eventId, id))).map((r) => r.userId),
    shares: (await db.select().from(sharingFeedback).where(eq(sharingFeedback.eventId, id))).map(
      (r) => r.userId,
    ),
    meetings: (await db.select().from(meetingFeedback).where(eq(meetingFeedback.eventId, id))).map(
      (r) => r.userId,
    ),
    usage: (await db.select().from(modelCalls).where(eq(modelCalls.eventId, id))).map(
      (r) => r.userId,
    ),
    cards: (await db.select().from(recommendationLog).where(eq(recommendationLog.eventId, id))).map(
      (r) => [r.viewerId, r.targetId],
    ),
    total: (await db.select().from(needTotals).where(eq(needTotals.eventId, id)))[0]?.total,
    summary: (await db.select().from(feedbackTotals).where(eq(feedbackTotals.eventId, id)))[0]
      ?.sections,
  };
}
