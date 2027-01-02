import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import type { EventGate, Membership } from "@jiaoji/schema";
import { createApp } from "@jiaoji/server";
import { contactFixture } from "./entry";
import { createContactApi, createContactBook } from "../../src/public";

type Member = Membership & { id: string; admission_id: string };
type Proof = { event_id: string; user_id: string; target_id: string; recommendation_id: string };
const origin = "https://campus.test";
export const note = "我想和你聊聊纸桥的结构。";
const start = "2021-01-01T00:00:00Z";
const end = "2091-01-01T00:00:00Z";

function participants() {
  const rooms = new Map<string, Map<string, Member>>();
  const published = new Map<string, EventGate>();
  const people = new Map<string, string>();
  const handles = new Map<string, string>();
  function arrive(eventId: string, id: string) {
    const seat: Member = {
      id,
      event_id: eventId,
      role: "member",
      state: "active",
      duties: [],
      joined_at: start,
      admission_id: randomUUID(),
    };
    rooms.get(eventId)!.set(id, seat);
    people.set(id, "active");
    return seat;
  }
  function host(ids: string[]) {
    const id = randomUUID();
    rooms.set(id, new Map());
    published.set(id, {
      id,
      title: "桥梁小工坊",
      status: "published",
      invite_code: null,
      join_policy: "direct",
      people_visibility: "members",
      registration_paused: false,
      join_deadline: null,
      capacity: 300,
      ends_at: end,
      created_at: start,
    });
    for (const member of ids) arrive(id, member);
    return id;
  }
  return { rooms, published, people, handles, arrive, host };
}

function signupsFor({ rooms }: ReturnType<typeof participants>) {
  const calls = { roster: 0, membership: 0, memberships: 0 };
  const seat = ({ event_id, user_id }: { event_id: string; user_id: string }) =>
    rooms.get(event_id)?.get(user_id) ?? null;
  const signups = {
    async sharedEvent({ a, b }: { a: string; b: string }) {
      const event_id = [...rooms].find(([, room]) => room.has(a) && room.has(b))?.[0] ?? null;
      return { event_id };
    },
    async roster({ event_id }: { event_id: string }) {
      calls.roster++;
      const members = [...(rooms.get(event_id)?.values() ?? [])].filter(
        (member) => member.state === "active",
      );
      return { members };
    },
    async membership(input: { event_id: string; user_id: string }) {
      calls.membership++;
      return { member: seat(input) };
    },
    async memberships({ user_id }: { user_id: string }) {
      calls.memberships++;
      return { items: [...rooms.values()].flatMap((room) => room.get(user_id) ?? []) };
    },
  };
  return { signups, calls };
}

function proofReader(
  group: ReturnType<typeof participants>,
  proofs: Map<string, Proof>,
  traffic: { recommendations: number },
): NonNullable<Parameters<typeof contactFixture>[5]> {
  return (user, input) => {
    if (!input.recommendation_id) return null;
    traffic.recommendations++;
    const fact = proofs.get(input.recommendation_id);
    if (
      !fact ||
      user !== fact.user_id ||
      input.target_id !== fact.target_id ||
      input.event_id !== fact.event_id
    )
      return null;
    const room = group.rooms.get(fact.event_id);
    const requester_admission_id = room?.get(fact.user_id)?.admission_id;
    const target_admission_id = room?.get(fact.target_id)?.admission_id;
    return requester_admission_id && target_admission_id
      ? { ...fact, requester_admission_id, target_admission_id }
      : null;
  };
}

function directory(group: ReturnType<typeof participants>) {
  const { people, published } = group;
  const { signups, calls } = signupsFor(group);
  const traffic = { gates: 0, cards: 0, recommendations: 0 };
  const proofs = new Map<string, Proof>();
  const identity = {
    async cards({ ids }: { ids: string[] }) {
      traffic.cards++;
      return {
        cards: ids
          .filter((id) => people.has(id))
          .map((id) => ({
            id,
            status: people.get(id)!,
            displayName: "搭桥人",
            handle: group.handles.get(id) ?? null,
            avatarUpdatedAt: null,
          })),
      };
    },
  };
  const events = {
    async gates({ event_ids = [] }: { event_ids?: string[] }) {
      traffic.gates++;
      return { events: event_ids.flatMap((id) => published.get(id) ?? []) };
    },
  };
  const verify = proofReader(group, proofs, traffic);
  return { calls, traffic, proofs, verify, services: { identity, signups, events } };
}

function routes(
  db: Db,
  key: string,
  services: ReturnType<typeof directory>["services"],
  verify: ReturnType<typeof directory>["verify"],
) {
  const auth = async (req: Request) => req.headers.get("user");
  const { app } = createApp([contactFixture(db, auth, origin, key, services, verify)]);
  const call = (user: string, path: string, method: string, body?: unknown) =>
    app.request(origin + "/api/contacts/" + path, {
      method,
      headers: { user, origin, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const send = (user: string, target_id: string, event_id?: string, extra: object = {}) =>
    call(user, "requests", "POST", { target_id, message: note, event_id, ...extra });
  const decide = (id: string, user: string, decision = "accepted") =>
    call(user, "requests/" + id, "PATCH", { decision });
  const inbox = async (user: string) => await (await call(user, "inbox", "GET")).json();
  return { send, decide, inbox, call };
}

type Settings = {
  clock?: () => Date;
  dailyRequestLimit?: number;
  pendingLimit?: number;
  withdrawResendLimit?: number;
};
export function campus(db: Db, options: Settings = {}) {
  const key = randomUUID();
  const group = participants();
  const { services, ...checks } = directory(group);
  Object.assign(services, options);
  const alice = randomUUID();
  const bob = randomUUID();
  const charlie = randomUUID();
  const event = group.host([alice, bob, charlie]);
  const api = createContactApi(db, key, services);
  const book = createContactBook(db, key, services);
  const handlers = routes(db, key, services, checks.verify);
  const submit = async (sender = alice, target = bob, eventId = event, extra: object = {}) => {
    const sent = await handlers.send(sender, target, eventId, extra);
    if (sent.status !== 201) throw new Error(`纸桥介绍未创建 ${sent.status}`);
    return ((await sent.json()) as { id: string }).id;
  };
  return {
    ...group,
    ...checks,
    ...handlers,
    services,
    api,
    book,
    alice,
    bob,
    charlie,
    event,
    submit,
  };
}
