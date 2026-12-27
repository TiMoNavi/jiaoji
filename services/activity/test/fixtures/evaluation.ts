import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { ActivityFeedback, type EventGate, type FeedbackInput } from "@jiaoji/schema";
import { createApp, httpGuards } from "@jiaoji/server";
import { expect } from "vitest";
import { feedbackSections, registerFeedback, type FeedbackRuntime } from "../../src/feedback";

const origin = "https://paper.example";
export const end = Date.parse("2031-06-07T15:00:00+08:00");
export const limit = end + 30 * 24 * 60 * 60 * 1000;
export const blank = { version: 0, opinion: null, topic: null };
export const liked = { version: 0, opinion: "again", topic: "venue" } satisfies FeedbackInput;

function event(): EventGate {
  return {
    id: randomUUID(),
    title: "折纸小船体验课",
    status: "published",
    invite_code: "FOLD",
    join_policy: "approval",
    people_visibility: "members",
    registration_paused: false,
    join_deadline: null,
    capacity: 100,
    ends_at: new Date(end).toISOString(),
    created_at: "2031-05-10T00:00:00Z",
  };
}

function audience(id: string, count: number) {
  const host = randomUUID();
  const guests = Array.from({ length: count }, () => randomUUID());
  const admin = guests.at(-1)!;
  const people = new Map<string, string | undefined>(
    [host, ...guests].map((user) => [user, randomUUID()]),
  );
  const signups: FeedbackRuntime["signups"] = {
    async standing({ event_id, user_id }) {
      if (id !== event_id || !people.has(user_id)) return { standing: null };
      const manager = user_id === host || user_id === admin;
      return {
        standing: {
          role: manager ? "organizer" : "member",
          participant: user_id !== host,
          onsite: manager,
        },
      };
    },
    async roster({ event_id }) {
      const members =
        event_id === id
          ? [...people].map(([user, admission_id]) => ({
              id: user,
              role: user === host ? ("organizer" as const) : ("member" as const),
              admission_id,
            }))
          : [];
      return { members };
    },
  };
  return { signups, host, admin, guests, people };
}

function client(runtime: FeedbackRuntime, id: string) {
  const guards = httpGuards(async (request) => request.headers.get("X-Paper-Member"), origin);
  const { app } = createApp([(api) => registerFeedback(api, guards, runtime)]);
  const path = (event: string) => "/api/events/" + event + "/activities/feedback";
  async function request(user: string, input?: unknown, query = "", source = origin, event = id) {
    return app.request(path(event) + query, {
      method: input ? "PUT" : "GET",
      headers: { Origin: source, "X-Paper-Member": user, "Content-Type": "application/json" },
      body: input ? JSON.stringify(input) : undefined,
    });
  }
  async function mine(user: string, input?: FeedbackInput) {
    const response = await request(user, input);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    return ActivityFeedback.parse(await response.json());
  }
  return { request, mine };
}

export function evaluation(db: Db, count = 5) {
  const gate = event();
  const gates = [gate];
  const participants = audience(gate.id, count);
  const now = new Date(end);
  const runtime: FeedbackRuntime = {
    db,
    clock: () => new Date(now),
    signups: participants.signups,
    events: {
      async gates({ event_ids }) {
        return { events: gates.filter((value) => event_ids?.includes(value.id)) };
      },
    },
  };
  const sections = (user = participants.host) => feedbackSections(runtime, user, gate.id);
  return {
    ...participants,
    ...client(runtime, gate.id),
    sections,
    runtime,
    gate,
    gates,
    now,
    id: gate.id,
  };
}
