/** 经真实内部接口验证同场阅读、项目依据与工具调用，不直读画像原始记录。 */
import { createHash, randomUUID } from "node:crypto";
import { conversations, messages } from "@jiaoji/agent/db";
import { activities } from "@jiaoji/activity/db";
import { events } from "@jiaoji/event/db";
import { eventMembers } from "@jiaoji/signup/db";
import { users } from "@jiaoji/identity/db";
import { type Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import {
  ACTIVITY_INTERNAL,
  ACTIVITY_PUBLICATION,
  EMPTY_EVENT_INFO,
  EVENT_INTERNAL,
  SIGNUP_INTERNAL,
  IDENTITY_INTERNAL,
  TOOL_INTERNAL,
  PROFILE_INTERNAL,
} from "@jiaoji/schema";
import { internalClient, internalGuard, internalHandler } from "@jiaoji/service-kit";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createIdentityApi } from "@jiaoji/identity/account/public";
import { createApp, remoteTools } from "@jiaoji/server";
import { createActivityApi } from "@jiaoji/activity/public";
import { createActivityModule } from "./support/local/activity";
import { createEventApi, createSignupApi } from "./support/local/events";
import { createMatchData } from "@jiaoji/match/member-data";
import { MemorySessions, createMatchService } from "@jiaoji/match/service";
import { remoteSources, createMatchServiceApp } from "@jiaoji/match/main";
import { createProfileModule, createProfileApi } from "./support/local/profile";
import { fakeChat } from "./support/fake-match-chat";

const origin = "https://jiaoji.test";
const secret = randomUUID();
const token = "match." + secret;
const callers = { match: createHash("sha256").update(secret).digest("hex") };
const via = (app: Hono): typeof fetch =>
  (async (input, init) => app.request(String(input), init)) as typeof fetch;

let core: Awaited<ReturnType<typeof createTestDb>>;
let service: ReturnType<typeof createMatchServiceApp>;
let db: Db;
let event: typeof events.$inferSelect;
const alice = randomUUID();
const bob = randomUUID();

const profileMethods = new Set<string>();
async function publish(userId: string, said: string) {
  const profile = createProfileModule(db, async (r) => r.headers.get("X-Test-User"), origin);
  const conversationId = randomUUID();
  await db.insert(conversations).values({ id: conversationId, userId, module: "profile" });
  await db.insert(messages).values({ conversationId, seq: 1, role: "user", content: said });
  await profile.tools
    .find((t) => t.definition.name === "profile_propose")!
    .run(
      { userId, conversationId, turn: 1 },
      {
        ops: [
          {
            op: "add",
            origin: "said",
            block: "cover",
            value: { headline: said },
            text: said,
            quote: said,
          },
        ],
      },
      { emitUi: async () => randomUUID() },
    );
  const published = await createApp([profile.register]).app.request(
    `${origin}/api/me/profile/publish`,
    {
      method: "POST",
      headers: { "X-Test-User": userId, Origin: origin, "Content-Type": "application/json" },
      body: "{}",
    },
  );
  expect(published.status).toBe(200);
}

function boardHandler() {
  const { report } = createActivityModule(db, async () => null, origin);
  return internalHandler(
    { ...ACTIVITY_INTERNAL, ...ACTIVITY_PUBLICATION },
    createActivityApi(db, createSignupApi(db), report, createEventApi(db)),
    internalGuard("activity", "api", { token, callers }),
  );
}

function coreServices() {
  const coreApp = new Hono();
  const apis = {
    identity: internalHandler(
      IDENTITY_INTERNAL,
      createIdentityApi(db, async (request) => {
        const match = /user=([\w-]+)/.exec(request.headers.get("Cookie") ?? "");
        return match?.[1] ?? null;
      }),
      token,
    ),
    event: internalHandler(EVENT_INTERNAL, createEventApi(db), token),
    signup: internalHandler(SIGNUP_INTERNAL, createSignupApi(db), token),
    profile: internalHandler(PROFILE_INTERNAL, createProfileApi(db), token),
    activity: boardHandler(),
  };
  for (const [name, handle] of Object.entries(apis)) {
    coreApp.post(`/internal/${name}/:method`, (c) => {
      const method = c.req.param("method");
      if (name === "profile") profileMethods.add(method);
      return handle(method, c.req.raw);
    });
  }
  return coreApp;
}

function installMatch(coreApp: Hono) {
  const connection = {
    identityUrl: "http://core",
    eventUrl: "http://core",
    profileUrl: "http://core",
    contactUrl: "http://core",
    token,
    fetch: via(coreApp),
  };
  const sources = remoteSources(connection);
  service = createMatchServiceApp({
    ...connection,
    service: createMatchService({
      data: createMatchData(sources),
      chat: fakeChat({ concepts: ["数据"] }).chat,
      sessions: new MemorySessions(),
      resolveEvent: async ({ userId }) =>
        (await sources.signups.matchEvent({ user_id: userId })).event_id ?? undefined,
    }),
  });
}

beforeAll(async () => {
  core = await createTestDb();
  db = core.db as unknown as Db;
  await db.insert(users).values([
    { id: alice, displayName: "甲", handle: "alice" },
    { id: bob, displayName: "乙", handle: "bob" },
  ]);
  const [created] = await db
    .insert(events)
    .values({
      info: { ...EMPTY_EVENT_INFO, title: "场" },
      status: "published",
      createdBy: alice,
    })
    .returning();
  event = created!;
  await db
    .insert(eventMembers)
    .values([alice, bob].map((userId) => ({ eventId: event.id, userId, state: "active" })));
  await publish(alice, "正在做数字展品的设计师");
  await publish(bob, "做数据产品的工程师");
  installMatch(coreServices());
}, 90_000);

afterAll(async () => core?.pg.close());

const person = (viewer: string | null, id: string) =>
  service.request(`${origin}/api/match/people/${id}`, {
    headers: viewer ? { Cookie: `user=${viewer}` } : {},
  });

/** 经通用的工具接口取推荐的 AI 工具，和对话服务用的是同一条路 */
const tool = async (name: string) => {
  const api = internalClient("tools", TOOL_INTERNAL, {
    url: "http://match",
    token,
    fetch: via(service),
  });
  return (await remoteTools([api])()).find((t) => t.definition.name === name)!;
};

/** 经内部接口调用 match.find */
const ask = async (query: string, scope: string) => {
  const find = await tool("match_find");
  return find.run(
    { userId: alice, conversationId: randomUUID(), turn: 1 },
    { query, scope },
    { emitUi: async () => "d-2" },
  );
};

async function publishedPageForParticipant() {
  const response = await person(alice, bob);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    brief: { id: bob, name: "乙" },
    facts: [{ text: "做数据产品的工程师" }],
    page: {
      meta: { publishedNo: 1, view: "event" },
      facts: [{ text: "做数据产品的工程师", source: { kind: "withheld" } }],
    },
  });
  expect(profileMethods).toEqual(new Set(["matchEvidence", "matchPage"]));
  expect((await person(null, bob)).status).toBe(401);
  expect((await person(alice, randomUUID())).status).toBe(404);
}

async function addBoards() {
  const at = { eventId: event.id, kindVersion: 1 };
  const [teams] = await db
    .insert(activities)
    .values({
      ...at,
      kind: "team",
      title: "组队",
      config: { max_size: 5, closes_at: null },
      state: { teams: {} },
    })
    .returning();
  await db.insert(activities).values({
    ...at,
    kind: "board",
    title: "作品",
    config: { closes_at: null },
    state: {
      entries: {
        [randomUUID()]: {
          title: "离线地图",
          summary: "没有网也能用",
          url: "",
          team_name: null,
          owner: bob,
          members: [bob, alice],
        },
      },
    },
  });
  return teams!.id;
}

async function teamProject() {
  const none = await ask("找做数据的人", "no_team");
  expect(none).toMatchObject({ error: expect.stringContaining("没有开组队") });

  const teamId = randomUUID();
  const team = { name: "数据队", recruiting: "", leader: bob, members: [bob], applicants: {} };
  const boardId = await addBoards();
  const detail = (await (await person(alice, bob)).json()) as { facts: { text: string }[] };
  expect(detail.facts.map((f) => f.text)).toContain(
    "在本场活动提交的项目《离线地图》（2 人一起做）：没有网也能用",
  );
  expect(await ask("找做数据的人", "no_team")).not.toHaveProperty("error");
  await db
    .update(activities)
    .set({ state: { teams: { [teamId]: team } } })
    .where(eq(activities.id, boardId));
  expect(await ask("找做数据的人", "no_team")).toMatchObject({
    error: expect.stringContaining("没有可以推荐的人"),
  });
}

async function toolDelivery() {
  const open = await tool("ui_open_person");
  const pushed: unknown[] = [];
  const result = await open.run(
    { userId: alice, conversationId: randomUUID(), turn: 1 },
    { id: bob },
    {
      emitUi: async (directive) => {
        pushed.push(directive);
        return "d-1";
      },
    },
  );
  expect(result).toEqual({ directive_id: "d-1", delivered: true });
  expect(pushed).toMatchObject([{ tool: "ui.open_person", args: { person: { id: bob } } }]);
}

describe("推荐服务单独部署", () => {
  it("经内部接口拿到同场成员的已发布画像", publishedPageForParticipant);
  it("本场项目当作依据，写明几个人做的；只在还没有队伍的人里找", teamProject);
  it("远程工具：指令由持有对话的一方推送，返回里换成真实的 directive_id", toolDelivery);
});
