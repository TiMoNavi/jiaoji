import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createApp } from "@jiaoji/server";
import {
  ProposeInput,
  type IDENTITY_INTERNAL,
  type InternalApi,
  type SIGNUP_INTERNAL,
} from "@jiaoji/schema";
import { createProfileModule, type ProfileService, type ProfileRoutesOptions } from "../src/index";
import { createProfileApi } from "../src/public";

const origin = "https://portrait.example";
export const everyone = randomUUID();
export const otherRoom = randomUUID();
export const coverText = "制作步行地图";
export const interestText = "周六常玩飞盘";

const unexpected = async (): Promise<never> => {
  throw new Error("不应访问资料或对话");
};
const conversations = {
  find: unexpected,
  create: unexpected,
  unbindEvent: unexpected,
  eventId: unexpected,
  bindEvent: unexpected,
  userTexts: unexpected,
  latestUserAt: unexpected,
};

type Directory = Pick<InternalApi<typeof IDENTITY_INTERNAL>, "cards" | "matchConsented">;
type Attendance = Pick<InternalApi<typeof SIGNUP_INTERNAL>, "activeMembers" | "sharedEvent">;

function makePeople() {
  const names = new Map<string, string>();
  const avatars = new Map<string, Date>();
  const members = new Set<string>();
  const consented = new Set<string>();
  const revoked = new Set<string>();
  const deleted = new Set<string>();
  const count = { cards: 0, match: 0, active: 0, default: 0 };
  const person = (id: string) => ({
    id,
    displayName: names.get(id) ?? "顾岚",
    handle: "map-" + id.slice(0, 8),
    status: deleted.has(id) ? "deleting" : "active",
    avatarUpdatedAt: avatars.get(id) ?? null,
  });
  const identity: Directory = {
    async cards({ ids }) {
      count.cards++;
      return { cards: ids.map(person) };
    },
    async matchConsented({ ids }) {
      count.match++;
      return { ids: ids.filter((id) => consented.has(id) && !revoked.has(id)) };
    },
  };
  const signups: Attendance = {
    async activeMembers({ event_id }) {
      count.active++;
      return { ids: event_id === everyone ? [...members] : [] };
    },
    async sharedEvent({ a, b }) {
      return { event_id: members.has(a) && members.has(b) ? everyone : null };
    },
  };
  return { names, avatars, members, consented, revoked, deleted, count, person, identity, signups };
}

function profileModule(
  db: Db,
  people: ReturnType<typeof makePeople>,
  files?: ProfileRoutesOptions["files"],
  materials?: ProfileRoutesOptions["materials"],
) {
  const { members, consented, revoked, count, person, signups } = people;
  const authenticate = async (req: Request) => req.headers.get("x-person");
  return createProfileModule(db, authenticate, origin, {
    files,
    materials: materials ?? { texts: unexpected, digest: async () => ({ items: [] }) },
    conversations,
    signups,
    contacts: { connected: async () => ({ connected: false }) },
    identity: {
      card: async (id) => person(id),
      byHandle: async (handle) =>
        [...members].map(person).find((item) => item.handle === handle) ?? null,
      async defaultMatchConsent(id) {
        count.default++;
        if (!revoked.has(id)) consented.add(id);
      },
    },
  });
}

export function sample(
  db: Db,
  files?: ProfileRoutesOptions["files"],
  materials?: ProfileRoutesOptions["materials"],
) {
  const people = makePeople();
  const { members, person, identity, signups } = people;
  const module = profileModule(db, people, files, materials);
  const service = module.service;
  const api = createProfileApi(db, { page: (id) => service.published(id), identity, signups });
  const app = createApp([module.register]).app;
  const action = (id: string | null, path: string, method = "GET", body?: unknown) =>
    app.request(origin + "/api" + path, {
      method,
      headers: { origin, "Content-Type": "application/json", ...(id ? { "x-person": id } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  const member = () => {
    const id = randomUUID();
    members.add(id);
    return id;
  };
  const publish = (id: string, input: unknown) => action(id, "/me/profile/publish", "POST", input);
  const preview = (id: string | null, query: string) => action(id, "/me/profile/preview?" + query);
  const page = (id: string, target: string) =>
    action(id, "/profiles/" + person(target).handle + "/page");
  const edit = (id: string, fact: string, input: unknown) =>
    action(id, "/me/profile/facts/" + fact, "PATCH", input);
  return { ...people, service, api, action, member, publish, preview, page, edit };
}

export async function createFact(
  service: ProfileService,
  id: string,
  block = "cover",
  text = coverText,
) {
  const value = block === "cover" ? { headline: text } : { title: text };
  const input = ProposeInput.parse({
    ops: [{ op: "add", block, text, value, quote: text, origin: "said" }],
  });
  const result = await service.propose(id, input, { actor: "ai", userTexts: async () => [text] });
  const fact = result.applied[0]?.fact_id;
  if (!fact) throw new Error("未生成虚构事实");
  return fact;
}

export async function pair(db: Db) {
  const room = sample(db);
  const viewer_id = room.member();
  const user_id = room.member();
  const cover = await createFact(room.service, user_id);
  const interest = await createFact(room.service, user_id, "interests", interestText);
  await room.service.publish(user_id, true);
  const viewers = { event_id: everyone, viewer_id };
  const read = () => room.api.matchEvidence({ ...viewers, ids: [user_id] });
  const page = (pub_no = 1) => room.api.matchPage({ ...viewers, user_id, pub_no });
  const unlock = async () => {
    await createFact(room.service, viewer_id);
    await room.service.publish(viewer_id);
  };
  return { room, user_id, viewer_id, cover, interest, read, page, unlock };
}
