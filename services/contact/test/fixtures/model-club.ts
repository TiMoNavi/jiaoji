import { randomUUID } from "node:crypto";
import { outbox, type Db } from "@jiaoji/db";
import { NotificationRequest, type Membership, type NotificationTarget } from "@jiaoji/schema";
import { createApp } from "@jiaoji/server";
import { and, eq } from "drizzle-orm";
import { createContactModule } from "../../src";
import { contactGrants } from "../../src/db";
import { canOpenIntroduction } from "../../src/notifications";

const origin = "https://model-club.test";
const message = "我给纸桥做了小车，想讨论桥面坡度。";
const since = "2020-03-21T12:00:00.000Z";

function sources(event_id: string, people: Map<string, string>) {
  const inactive = new Set<string>();
  const members = new Map<string, Membership>();
  for (const id of people.keys()) {
    members.set(id, { event_id, role: "member", duties: [], state: "active", joined_at: since });
  }
  const identity = {
    async cards({ ids }: { ids: string[] }) {
      return {
        cards: ids
          .filter((id) => people.has(id))
          .map((id) => ({
            id,
            status: inactive.has(id) ? "deleting" : "active",
            displayName: people.get(id)!,
            handle: null,
            avatarUpdatedAt: null,
          })),
      };
    },
  };
  const signups = {
    async membership(input: { event_id: string; user_id: string }) {
      const member = members.get(input.user_id);
      return { member: input.event_id === event_id ? (member ?? null) : null };
    },
    async sharedEvent({ a, b }: { a: string; b: string }) {
      const active = [a, b].every((id) => members.get(id)?.state === "active");
      return { event_id: active ? event_id : null };
    },
  };
  return { inactive, members, identity, signups };
}

function requests(db: Db, services: ReturnType<typeof sources>, sender: string, receiver: string) {
  const module = createContactModule(
    db,
    async (request) => request.headers.get("user"),
    origin,
    randomUUID(),
    services,
  );
  const { app } = createApp([module]);
  const call = (user: string, method: string, path: string, input: unknown) =>
    app.request(`${origin}/api/contacts/requests${path}`, {
      method,
      headers: { user, origin, "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
  const send = (from: string = sender, to: string = receiver) =>
    call(from, "POST", "", { target_id: to, message });
  const decide = (id: string, decision: "accepted" | "ignored", user: string = receiver) =>
    call(user, "PATCH", `/${id}`, { decision });
  const submit = async () => {
    const response = await send();
    if (response.status !== 201) throw new Error(`创建虚构介绍失败（${response.status}）`);
    return ((await response.json()) as { id: string }).id;
  };
  return { send, decide, submit };
}

export function modelClub(db: Db) {
  const eventId = randomUUID();
  const sender = randomUUID();
  const receiver = randomUUID();
  const peer = randomUUID();
  const people = new Map([
    [sender, "纸桥搭建者"],
    [receiver, "展台设计者"],
    [peer, "场内引导员"],
  ]);
  const services = sources(eventId, people);
  const grants = () => db.select().from(contactGrants).where(eq(contactGrants.eventId, eventId));
  const notices = async () => {
    const rows = await db
      .select()
      .from(outbox)
      .where(and(eq(outbox.key, eventId), eq(outbox.topic, "notification.requested")))
      .orderBy(outbox.id);
    return rows.map((row) => NotificationRequest.parse(row.payload));
  };
  const open = (input: NotificationTarget & { user_id: string }) =>
    canOpenIntroduction(db, services, input);
  return {
    eventId,
    sender,
    receiver,
    peer,
    grants,
    notices,
    open,
    services,
    ...requests(db, services, sender, receiver),
  };
}

export function reference(input: NotificationTarget, user_id: string) {
  const { event_id, kind, target_id, version } = input;
  return { event_id, kind, target_id, version, user_id };
}
