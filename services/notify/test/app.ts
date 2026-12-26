import { randomUUID } from "node:crypto";
import { NOTIFICATION_TARGET, type NotificationTarget } from "@jiaoji/schema";
import type { Db } from "@jiaoji/db";
import { createNotifyServiceApp } from "../src/main";

function published(event: string) {
  return {
    id: event,
    title: "纸艺工作坊",
    status: "published",
    invite_code: null,
    join_policy: "open",
    people_visibility: "members",
    registration_paused: false,
    join_deadline: null,
    capacity: null,
    ends_at: null,
    created_at: "2026-12-26T12:00:00Z",
  };
}

export type CheckTarget = (
  service: string,
  input: NotificationTarget & { user_id: string },
  request: Request,
) => Promise<Response> | Response;

export function serviceFixture(db: Db, person: string, event: string, check?: CheckTarget) {
  const token = randomUUID();
  const replies: Record<string, unknown> = {
    "/internal/identity/authenticate": { user_id: person },
    "/internal/event/gates": { events: [published(event)] },
    "/internal/signup/membership": {
      member: {
        event_id: event,
        role: "member",
        duties: [],
        state: "active",
        joined_at: "2026-12-26T12:00:00Z",
      },
    },
  };
  const app = createNotifyServiceApp({
    db,
    token,
    origin: "https://example.test",
    identityUrl: "http://identity",
    eventUrl: "http://event",
    activityUrl: "http://activity",
    contactUrl: "http://contact",
    signupUrl: "http://signup",
    fetch: async (input, init) => {
      const request = new Request(input, init);
      const path = new URL(request.url).pathname;
      if (request.headers.get("Authorization") !== "Bearer " + token)
        return new Response(null, { status: 401 });
      const owner = /^\/internal\/(activity|contact|event)\/notificationTarget$/.exec(path)?.[1];
      if (check && owner && new URL(request.url).hostname === owner) {
        return check(owner, NOTIFICATION_TARGET.input.parse(await request.json()), request);
      }
      return replies[path] ? Response.json(replies[path]) : new Response(null, { status: 404 });
    },
  });
  return { app, token, replies };
}
