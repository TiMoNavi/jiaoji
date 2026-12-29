import { createHash, randomUUID } from "node:crypto";
import { NOTIFICATION_TARGET, type NotificationTarget } from "@jiaoji/schema";
import type { Db } from "@jiaoji/db";
import { createNotifyModule } from "../src";
import { targetResolver } from "../src/compose";
import { createApp, remoteSession } from "@jiaoji/server";
import { internalClient, internalGuard, internalHandler } from "@jiaoji/service-kit";
import {
  ACTIVITY_INTERNAL,
  EVENT_INTERNAL,
  SIGNUP_INTERNAL,
  IDENTITY_INTERNAL,
  CONTACT_INTERNAL,
  NOTIFY_INTERNAL,
} from "@jiaoji/schema";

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
  const key = randomUUID();
  const token = "api." + key;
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
    callers: { api: createHash("sha256").update(key).digest("hex") },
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

interface NotifyServiceOptions {
  db: Db;
  origin: string;
  identityUrl: string;
  eventUrl: string;
  signupUrl: string;
  activityUrl: string;
  contactUrl: string;
  token: string;
  callers: Record<string, string>;
  clock?: () => Date;
  introductionWindowMs?: number;
  fetch?: typeof fetch;
}

function clients(options: NotifyServiceOptions) {
  const at = (url: string) => ({ url, token: options.token, fetch: options.fetch });
  const events = internalClient("event", EVENT_INTERNAL, at(options.eventUrl));
  const activities = internalClient("activity", ACTIVITY_INTERNAL, at(options.activityUrl));
  const contacts = internalClient("contact", CONTACT_INTERNAL, at(options.contactUrl));
  return {
    identity: internalClient("identity", IDENTITY_INTERNAL, at(options.identityUrl)),
    events,
    signups: internalClient("signup", SIGNUP_INTERNAL, at(options.signupUrl)),
    clock: options.clock,
    introductionWindowMs: options.introductionWindowMs,
    availableIntroductions: contacts.availableIntroductions,
    notificationTarget: targetResolver({
      event: events.notificationTarget,
      activity: activities.notificationTarget,
      contact: contacts.notificationTarget,
    }),
  };
}

function assemble(options: NotifyServiceOptions) {
  const sources = clients(options);
  const session = remoteSession(sources.identity);
  const { register, service } = createNotifyModule(options.db, session, options.origin, sources);
  const { app } = createApp([register]);
  const api = internalHandler(
    NOTIFY_INTERNAL,
    { summary: ({ user_id, event_id }) => service.summary(user_id, event_id) },
    internalGuard("notify", "api", options),
  );
  app.post("/internal/notify/:method", (c) => api(c.req.param("method"), c.req.raw));
  return { app, service, sources };
}

function createNotifyServiceApp(options: NotifyServiceOptions) {
  return assemble(options).app;
}
