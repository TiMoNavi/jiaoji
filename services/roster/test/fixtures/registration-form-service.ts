import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import type { Membership, RosterEvent } from "@jiaoji/schema";
import { createApp } from "@jiaoji/server";
import { vi } from "vitest";
import { createRosterModule } from "../../src";
import { createRosterApi } from "../../src/public";
import type { RosterDeps } from "../../src/service";
import { enrollmentFixture, host, visitor } from "./enrollment";
import { text, writing } from "./registration-form";

const origin = "https://example.invalid";
const questions = [{ ...text, prefill_field: "name" }];
export const input = {
  version: 1,
  submission_id: randomUUID(),
  confirm_prefill: true,
  answers: [{ ...writing, value: "虚构林" }],
};

export function serviceFixture(db: Db) {
  const fixture = enrollmentFixture(db, "approval");
  const { event, service } = fixture;
  const module = createRosterModule(
    service,
    async (request) => request.headers.get("x-test-user"),
    origin,
  );
  const { app } = createApp([module.register]);
  const url = "/api/events/" + event.id + "/roster/form";
  const request = async (user: string, path: string, method = "GET", body?: unknown) =>
    app.request(url + path, {
      method,
      headers: {
        "x-test-user": user,
        "x-invite-code": "FOREST",
        "content-type": "application/json",
        origin,
      },
      body: JSON.stringify(body),
    });
  const edit = () => request(host, "", "PUT", { enabled: true, version: 0, questions });
  const mine = (user = visitor) => request(user, "/mine");
  const submit = (user = visitor, body: unknown = input) =>
    request(user, "/mine/submit", "POST", body);
  const api = createRosterApi(db);
  const complete = (user = visitor) =>
    api.registrationComplete({ event_id: event.id, user_id: user });
  const draft = (user = visitor) =>
    request(user, "/mine/draft", "PUT", { version: 1, answers: input.answers });
  const revision = () => request(host, "", "PUT", { enabled: true, version: 1, questions });
  const version = (user: string, number: number) => request(user, "/mine?version=" + number);
  return { ...fixture, edit, mine, submit, complete, draft, revision, version };
}

export function copyFixture(db: Db, source: RosterEvent) {
  const target: RosterEvent = { ...source, id: randomUUID(), status: "draft" };
  const memberships = new Map<string, Membership>();
  for (const event of [source, target]) {
    memberships.set(event.id, {
      event_id: event.id,
      role: "organizer",
      state: "active",
      duties: [],
      joined_at: null,
    });
  }
  const membership: RosterDeps["signups"]["membership"] = async ({ event_id, user_id }) => ({
    member: user_id === host ? (memberships.get(event_id) ?? null) : null,
  });
  const brief: RosterDeps["events"]["brief"] = async ({ event_id }) => ({
    event: [source, target].find((event) => event.id === event_id) ?? null,
  });
  const lockedBrief = vi.fn<RosterDeps["events"]["lockedBrief"]>(async () => target);
  const api = createRosterApi(db, { signups: { membership }, events: { brief, lockedBrief } });
  const request = { source_event_id: source.id, event_id: target.id, user_id: host };
  return { target, memberships, api, request, lockedBrief };
}
