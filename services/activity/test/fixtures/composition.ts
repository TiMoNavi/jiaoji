import { createHash, randomUUID } from "node:crypto";
import { Hono } from "hono";
import type { Db } from "@jiaoji/db";
import { createApp } from "@jiaoji/server";
import type { ActivityServiceOptions } from "../../src/main";
import { createActivityServiceApp } from "../../src/main";
import { createActivityModule } from "../../src";
import { evaluation } from "./evaluation";

const origin = "https://paper.example";
const names = ["api", "event", "match", "assistant", "notify", "signup"];
type Room = ReturnType<typeof evaluation>;

function localModule(db: Db, room: Room) {
  const module = createActivityModule(
    db,
    async (request) => request.headers.get("X-Paper-Member"),
    origin,
    {
      clock: room.runtime.clock,
      signups: { ...room.signups, matchEvent: async () => ({ event_id: room.id }) },
      events: {
        ...room.runtime.events,
        hosts: async () => {
          throw Error("无需主持人名单");
        },
      },
      cards: async () => new Map(),
    },
  );
  const { app } = createApp([module.register]);
  function feedback(user: string, input?: unknown) {
    return app.request("/api/events/" + room.id + "/activities/feedback", {
      method: input ? "PUT" : "GET",
      headers: { Origin: origin, "X-Paper-Member": user, "Content-Type": "application/json" },
      body: input ? JSON.stringify(input) : undefined,
    });
  }
  return { feedback, service: module.service };
}

function peers(room: Room) {
  const remote = new Hono();
  const publications = new Set<string>();
  const profiles: string[][] = [];
  remote.post("/internal/event/gates", async (c) =>
    c.json(await room.runtime.events.gates(await c.req.json())),
  );
  remote.post("/internal/signup/standing", async (c) =>
    c.json(await room.signups.standing(await c.req.json())),
  );
  remote.post("/internal/signup/roster", async (c) =>
    c.json(await room.signups.roster(await c.req.json())),
  );
  remote.post("/internal/identity/cards", (c) => c.json({ cards: [] }));
  remote.post("/internal/profile/publishedUserIds", async (c) => {
    if (new URL(c.req.url).hostname !== "profile.test") throw Error("未使用画像服务地址");
    const { ids } = await c.req.json<{ ids: string[] }>();
    profiles.push(ids);
    return c.json({ ids: ids.filter((id) => publications.has(id)), public_ids: [] });
  });
  const fetch = (async (input, init) =>
    remote.request(String(input), init)) as typeof globalThis.fetch;
  return { fetch, profiles, publications };
}

function serviceOptions(room: Room, fetch: typeof globalThis.fetch) {
  const keys = new Map(names.map((name) => [name, randomUUID()]));
  const callers = Object.fromEntries(
    [...keys].map(([name, key]) => [name, createHash("sha256").update(key).digest("hex")]),
  );
  const options: ActivityServiceOptions = {
    db: room.runtime.db,
    clock: room.runtime.clock,
    origin,
    identityUrl: "https://identity.test",
    profileUrl: "https://profile.test",
    eventUrl: "https://event.test",
    signupUrl: "https://signup.test",
    token: randomUUID(),
    callers,
    fetch,
  };
  const app = createActivityServiceApp(options);
  function call(caller: string, method: string, input: unknown = {}) {
    return app.request("/internal/activity/" + method, {
      method: "POST",
      headers: {
        authorization: "Bearer " + caller + "." + keys.get(caller),
        "content-type": "application/json",
      },
      body: JSON.stringify(input),
    });
  }
  return { call, options, callers };
}

export function composition(db: Db) {
  const room = evaluation(db);
  const { profiles, publications, fetch } = peers(room);
  return {
    ...room,
    ...localModule(db, room),
    ...serviceOptions(room, fetch),
    profiles,
    publications,
  };
}
