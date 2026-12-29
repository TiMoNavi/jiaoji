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

function eventSource(id: string) {
  return {
    async gates() {
      return {
        events: [
          {
            id,
            title: "纸桥小组",
            status: "published",
            invite_code: null,
            join_policy: "direct",
            people_visibility: "members",
            registration_paused: false,
            join_deadline: null,
            capacity: 300,
            ends_at: null,
            created_at: since,
          },
        ],
      };
    },
  };
}

type Seat = Membership & { admission_id: string };
function signupsFor(members: Map<string, Seat>, eventId: string) {
  return {
    async roster({ event_id }: { event_id: string }) {
      const active = [...members].filter(([, seat]) => seat.state === "active");
      return { members: eventId === event_id ? active.map(([id, seat]) => ({ id, ...seat })) : [] };
    },
    async memberships({ user_id }: { user_id: string }) {
      const seat = members.get(user_id);
      return { items: seat ? [seat] : [] };
    },
  };
}

export function sources(event_id: string, people: Map<string, string>) {
  const inactive = new Set<string>();
  const members = new Map<string, Seat>();
  for (const id of people.keys()) {
    members.set(id, {
      event_id,
      admission_id: randomUUID(),
      role: "member",
      duties: [],
      state: "active",
      joined_at: since,
    });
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
  return {
    inactive,
    members,
    identity,
    signups: signupsFor(members, event_id),
    events: eventSource(event_id),
  };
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
  const withdraw = (id: string) => call(sender, "PATCH", "/" + id, { action: "withdraw" });
  return { send, decide, submit, withdraw };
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
