import { createHash, randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import type { Redis } from "ioredis";
import { expect, it, vi } from "vitest";
import { createMatchServiceApp, remoteSources } from "../src/main";
import { assembleMatch } from "../src/assembly";
import { recorded } from "./fixtures/recorded";

const connections = {
  identityUrl: "https://identity.invalid",
  eventUrl: "https://event.invalid",
  profileUrl: "https://profile.invalid",
  contactUrl: "https://contact.invalid",
  token: randomUUID(),
};

it("报名、板块、名单走办活动的主地址，找人只持有三项联系状态查询", async () => {
  const locations = new Map<string, string>();
  const fetch: typeof globalThis.fetch = async (input) => {
    const { pathname, origin } = new URL(String(input));
    locations.set(pathname, origin);
    if (pathname.endsWith("publicationTargets")) return Response.json({ targets: [] });
    if (pathname.endsWith("cleanup")) return Response.json({ cleaned: true });
    return Response.json({ members: [], events: [], ids: [], public_ids: [] });
  };
  const sources = remoteSources({ ...connections, fetch });
  const event_id = randomUUID(),
    user_id = randomUUID();
  await sources.events.gates({ event_ids: [event_id] });
  await sources.signups.roster({ event_id });
  await sources.activities.publicationTargets({ event_id, user_id });
  await sources.rosters.cleanup({
    event_id,
    ends_at: new Date().toISOString(),
    summary_complete: true,
  });
  await sources.profiles.publishedUserIds({ ids: [user_id] });
  expect(Object.fromEntries(locations)).toEqual({
    "/internal/event/gates": connections.eventUrl,
    "/internal/signup/roster": connections.eventUrl,
    "/internal/activity/publicationTargets": connections.eventUrl,
    "/internal/roster/cleanup": connections.eventUrl,
    "/internal/profile/publishedUserIds": connections.profileUrl,
  });
  expect(Object.keys(sources.contact).sort()).toEqual([
    "incomingSource",
    "meetingSource",
    "pendingIntroductions",
  ]);
});

async function recommendation() {
  const { discover, policy, rows, s } = recorded();
  await discover();
  const input = {
    event_id: s.eventId,
    user_id: s.actor,
    target_id: s.target,
    recommendation_id: rows[0]!.recommendationId,
  };
  const app = fixtureServer(policy);
  const call = (name: string, body = input) =>
    app.request("/internal/match/recommendationSource", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + (name ? name + "." + name : "") + connections.token,
      },
      body: JSON.stringify(body),
    });
  return { call, input, s };
}

function fixtureServer(policy: ReturnType<typeof recorded>["policy"]) {
  const db = {} as Db;
  const options = {
    ...connections,
    fetch: vi.fn(async () => {
      throw Error("不应读取其他服务");
    }),
  };
  const features = assembleMatch({
    db,
    redis: {} as Redis,
    sources: remoteSources(options),
    chat: vi.fn(async () => {
      throw Error("不应调用模型");
    }),
  });
  Object.assign(features.policy, policy);
  const callers = Object.fromEntries(
    ["api", "agent", "contact"].map((name) => [
      name,
      createHash("sha256")
        .update(name + options.token)
        .digest("hex"),
    ]),
  );
  return createMatchServiceApp({
    ...options,
    db,
    features,
    callers,
    service: features.service,
    origin: "https://match.invalid",
  });
}

it("正式推荐核对路由仅具名入口可用，不能从请求中自填双方入场凭据", async () => {
  const { call, input, s } = await recommendation();
  for (const name of ["", "agent", "contact"]) expect((await call(name)).status).toBe(401);
  const forged = {
    ...input,
    target_admission_id: randomUUID(),
    requester_admission_id: randomUUID(),
  };
  expect((await call("api", forged)).status).toBe(400);
  const valid = await call("api");
  expect(valid.status).toBe(200);
  expect(await valid.json()).toEqual({
    available: true,
    proof: {
      ...input,
      requester_admission_id: s.members[0]!.admission_id,
      target_admission_id: s.members[1]!.admission_id,
    },
  });
  s.members[0]!.admission_id = randomUUID();
  expect(await (await call("api")).json()).toEqual({ available: false, proof: null });
});
