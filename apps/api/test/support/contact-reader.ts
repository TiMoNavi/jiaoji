import { randomUUID } from "node:crypto";
import { createContactApi } from "@jiaoji/contact/public";
import type { Db } from "@jiaoji/db";
import { events } from "@jiaoji/event/db";
import { createIdentityApi } from "@jiaoji/identity/account/public";
import { users } from "@jiaoji/identity/db";
import { eventMembers } from "@jiaoji/signup/db";
import { ContactCodeSettings, EMPTY_EVENT_INFO, ProfileContactSection, Uuid } from "@jiaoji/schema";
import { createApp } from "@jiaoji/server";
import { expect } from "vitest";
import { createContactModule } from "./local/contacts";
import { createEventApi, localSignups } from "./local/events";
import { createMeModule } from "./local/me";
import { publishProfile } from "./local/publication";

const origin = "https://contact.test";
export const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
function application(db: Db) {
  const key = randomUUID();
  const authenticate = async (request: Request) => request.headers.get("X-Test-User");
  const directory = {
    identity: createIdentityApi(db),
    signups: localSignups(db),
    events: createEventApi(db),
  };
  const contacts = createContactApi(db, key, directory);
  const me = createMeModule(db, authenticate, origin, { contacts });
  const exchange = createContactModule(db, authenticate, origin, key);
  const { app } = createApp([me.register, exchange]);
  const call = (user: string | null, path: string, method = "GET", data?: object) =>
    app.request(origin + "/api" + path, {
      method,
      headers: {
        Origin: origin,
        "Content-Type": data instanceof Uint8Array ? "image/jpeg" : "application/json",
        ...(user ? { "X-Test-User": user } : {}),
      },
      body: data instanceof Uint8Array ? Buffer.from(data) : JSON.stringify(data),
    });
  return { call, contacts };
}

async function participants(db: Db, publicPage: boolean) {
  const owner = randomUUID();
  const viewer = randomUUID();
  const stranger = randomUUID();
  const handle = "host-" + owner.slice(0, 12);
  const event = randomUUID();
  await db.insert(users).values([
    { id: owner, handle, displayName: "乔木" },
    { id: viewer, displayName: "周禾" },
    { id: stranger, displayName: "新来的" },
  ]);
  await db
    .insert(events)
    .values({ id: event, createdBy: owner, status: "published", info: EMPTY_EVENT_INFO });
  await db.insert(eventMembers).values(
    [owner, viewer].map((userId) => ({
      eventId: event,
      userId,
      state: "active",
      joinedAt: new Date(),
    })),
  );
  await publishProfile(db, owner, publicPage);
  await publishProfile(db, viewer, false);
  return { owner, viewer, stranger, handle, event };
}

export async function contactRoom(db: Db, publicPage = true) {
  const { call, contacts } = application(db);
  const { owner, viewer, stranger, handle, event } = await participants(db, publicPage);
  const summary = "/profiles/" + handle;
  const profile = summary + "/contacts";
  const byId = "/profiles/by-id/" + owner + "/contacts";
  const activity = byId + "?event_id=" + event;
  const read = async (user: string | null, path = profile) => {
    const response = await call(user, path);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    return ProfileContactSection.parse(await response.json());
  };
  const settings = async () =>
    ContactCodeSettings.parse(await (await call(owner, "/me/contact-qrs/settings")).json());
  return {
    call,
    contacts,
    owner,
    viewer,
    stranger,
    event,
    profile,
    summary,
    byId,
    activity,
    read,
    settings,
  };
}

export type Room = Awaited<ReturnType<typeof contactRoom>>;

export async function send({ call, owner, viewer, event }: Room) {
  const result = await call(viewer, "/contacts/requests", "POST", {
    event_id: event,
    target_id: owner,
    message: "想了解你是怎么搭纸桥的。",
  });
  expect(result.status).toBe(201);
  return Uuid.parse(((await result.json()) as { id?: unknown }).id);
}

export async function accept(group: Room, pending?: string) {
  const grant = pending ?? (await send(group));
  const result = await group.call(group.owner, "/contacts/requests/" + grant, "PATCH", {
    decision: "accepted",
  });
  expect(result.status).toBe(200);
  return grant;
}
