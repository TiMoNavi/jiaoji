import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import type { DomainEventTopic, DomainEventPayload, NotificationRequest } from "@jiaoji/schema";
import type { Redis } from "ioredis";
import { expect, vi } from "vitest";
import { notificationFixture, type FixtureSources } from "./entry";
import { createNotifyConsumer } from "../src/consume";

function sourceFixture() {
  const first = randomUUID();
  const second = randomUUID();
  const members = new Map<string, string>([
    [first, "active"],
    [second, "active"],
  ]);
  const deleting = new Set<string>();
  const time = { now: Date.parse("2026-12-26T12:00:00Z") };
  const sources: FixtureSources = {
    clock: () => new Date(time.now),
    events: {
      gates: async ({ event_ids }) => ({
        events: event_ids.map((id) => ({ id, status: "published" })),
      }),
      context: async ({ event_id }) => ({ context: { id: event_id, phase_version: 3 } }),
    },
    signups: {
      managers: async () => ({ ids: [first] }),
      activeMembers: async () => ({
        ids: [...members].filter(([, state]) => state === "active").map(([id]) => id),
      }),
      membership: async ({ user_id, event_id }) => ({
        member: members.has(user_id)
          ? { event_id, role: "member", state: members.get(user_id)! }
          : null,
      }),
    },
    identity: {
      cards: async ({ ids }) => ({
        cards: ids.map((id) => ({ id, status: deleting.has(id) ? "deleting" : "active" })),
      }),
      isDeleting: async ({ user_id }) => ({ deleting: deleting.has(user_id) }),
    },
    notificationTarget: vi.fn(async () => ({ available: true })),
  };
  return { first, second, members, deleting, time, sources };
}

function stream(db: Db, sources: FixtureSources) {
  const entries: [string, string[]][] = [];
  const redis = {
    xgroup: vi.fn(),
    xautoclaim: async () => ["0-0", []],
    xreadgroup: async () => [["test", entries.splice(0)]],
    xack: vi.fn(),
    xpending: async () => [],
  };
  async function consume<T extends DomainEventTopic>(
    topic: T,
    payload: DomainEventPayload<T>,
    id: string = randomUUID(),
  ) {
    const consumer = createNotifyConsumer(db, redis as unknown as Redis, sources);
    await consumer.ensureGroup();
    const key = randomUUID();
    entries.push([key, ["id", id, "topic", topic, "payload", JSON.stringify(payload), "key", key]]);
    await consumer.poll();
    expect(redis.xack).toHaveBeenCalledWith(expect.any(String), "notify-inbox", key);
  }
  return consume;
}

export function fixture(db: Db) {
  const context = sourceFixture();
  const { first, second, sources } = context;
  const event = randomUUID();
  const request: NotificationRequest = {
    event_id: event,
    target_id: randomUUID(),
    kind: "team_request",
    version: 1,
    occurred_at: sources.clock!().toISOString(),
    recipient_ids: [first, second],
  };
  const consume = stream(db, sources);
  const service = notificationFixture(db, sources);
  const queue = (body: NotificationRequest = request, id?: string) =>
    consume("notification.requested", body, id);
  const publish = async (body: NotificationRequest = request, id?: string) => {
    await queue(body, id);
    await service.flush();
  };
  return { ...context, event, request, consume, service, queue, publish };
}
