import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import type { Membership, RosterEvent } from "@jiaoji/schema";
import { createApp, httpGuards } from "@jiaoji/server";
import { vi } from "vitest";
import { formRoutes, registrationComplete } from "../../src/forms";
import { createRosterRuntime } from "../../src/service/runtime";
import type { RosterDeps } from "../../src/service/types";
import { form, manager, member, owner } from "./registration-form";

const origin = "https://event.example.invalid";
export const inviteCode = "BRIDGE";
export const change = { enabled: true, questions: form.questions, version: 0 };

function fakeEvent() {
  const event: RosterEvent = {
    id: randomUUID(),
    title: "虚构纸桥工坊",
    status: "published",
    ends_at: null,
    join_policy: "open",
  };
  const brief = vi.fn<RosterDeps["events"]["brief"]>(async ({ invite_code, event_id }) => {
    if (invite_code === inviteCode || event_id === event.id) return { event };
    return { event: null };
  });
  const gates = vi.fn<RosterDeps["events"]["gates"]>(async () => ({ events: [] }));
  return {
    event,
    events: {
      brief,
      gates,
      lockedBrief: vi.fn<RosterDeps["events"]["lockedBrief"]>(async () => event),
    },
  };
}

function fakeSignups(event: RosterEvent) {
  const states = new Map<string, string>([
    [member.user_id, "active"],
    [manager.user_id, "active"],
  ]);
  const signups: RosterDeps["signups"] = {
    async memberships({ user_id }) {
      const { member } = await signups.membership({ user_id, event_id: event.id });
      return { items: member ? [member] : [] };
    },
    async standing({ event_id, user_id }) {
      if (event_id !== event.id || states.get(user_id) !== "active") return { standing: null };
      const role = user_id === manager.user_id ? "organizer" : "member";
      return { standing: { role, participant: true, onsite: true } };
    },
    async membership({ event_id, user_id }) {
      const state = states.get(user_id);
      if (!state || event_id !== event.id) return { member: null };
      const current: Membership = { event_id, state, role: "member", duties: [], joined_at: null };
      return { member: current };
    },
    admit: vi.fn(),
    recheckAfterAnswers: vi.fn(async () => {}),
  };
  return { states, signups };
}

interface RequestOptions {
  user?: string | null;
  eventId?: string;
  invite?: string | null;
  from?: string;
  body?: unknown;
}

function application(runtime: ReturnType<typeof createRosterRuntime>, event: RosterEvent) {
  const guards = httpGuards(async (request) => request.headers.get("x-test-user"), origin);
  const { app } = createApp([(api) => formRoutes(api, runtime, guards)]);
  return async (method: string, suffix: string, options: RequestOptions = {}) => {
    const { user = owner.user_id, eventId = event.id, invite = inviteCode, body } = options;
    const headers = new Headers({
      origin: options.from ?? origin,
      "content-type": "application/json",
    });
    if (user) headers.set("x-test-user", user);
    if (invite) headers.set("X-Invite-Code", invite);
    return app.request("/api/events/" + eventId + "/roster/form" + suffix, {
      headers,
      method,
      body: JSON.stringify(body),
    });
  };
}

export function fixture(db: Db) {
  const { event, events } = fakeEvent();
  const { signups, states } = fakeSignups(event);
  const onboarding = { onboarding: vi.fn(), saveOnboarding: vi.fn() };
  const runtime = createRosterRuntime(db, {
    events,
    signups,
    onboarding,
    identity: { cards: vi.fn(), digest: vi.fn(), verified: vi.fn() },
    attempts: { take: vi.fn() },
    clock: () => new Date("2027-03-08T03:00:00.000Z"),
  });
  const request = application(runtime, event);
  const edit = (body: unknown = change) => request("PUT", "", { user: manager.user_id, body });
  const complete = (user = owner.user_id) => registrationComplete(db, event.id, user);
  return { event, events, states, signups, onboarding, request, edit, complete };
}
