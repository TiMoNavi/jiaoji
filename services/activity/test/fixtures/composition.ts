import { createHash, randomUUID } from "node:crypto";
import { ACTIVITY_INTERNAL } from "@jiaoji/schema";
import { internalGuard, internalHandler } from "@jiaoji/service-kit";
import type { Db } from "@jiaoji/db";
import { createApp } from "@jiaoji/server";
import { createActivityApi } from "../../src/public";
import { createActivityModule } from "../../src";
import { evaluation } from "./evaluation";

const origin = "https://paper.example";
const names = ["api", "event", "match", "agent", "assistant", "notify", "signup"];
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
  return { feedback, service: module.service, report: module.report };
}

function serviceOptions(room: Room, report: ReturnType<typeof localModule>["report"]) {
  const keys = new Map(names.map((name) => [name, randomUUID()]));
  const callers = Object.fromEntries(
    [...keys].map(([name, key]) => [name, createHash("sha256").update(key).digest("hex")]),
  );
  const auth = { token: randomUUID(), callers };
  const { db, events, signups, clock } = room.runtime;
  const publications = new Set<string>();
  const profiles: string[][] = [];
  const reader = {
    async publishedUserIds({ ids }: { ids: string[] }) {
      profiles.push(ids);
      return { ids: ids.filter((id) => publications.has(id)), public_ids: [] };
    },
  };
  const api = createActivityApi(db, signups, report, events, reader, clock);
  const handler = internalHandler(ACTIVITY_INTERNAL, api, internalGuard("activity", "api", auth));
  function call(caller: string, method: string, input: unknown = {}) {
    return handler(
      method,
      new Request(origin + "/internal/activity/" + method, {
        method: "POST",
        headers: {
          authorization: "Bearer " + caller + "." + keys.get(caller),
          "content-type": "application/json",
        },
        body: JSON.stringify(input),
      }),
    );
  }
  return { call, api, callers, publications, profiles };
}

export function composition(db: Db) {
  const room = evaluation(db);
  const local = localModule(db, room);
  return { ...room, ...local, ...serviceOptions(room, local.report) };
}
