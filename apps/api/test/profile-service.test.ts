/**
 * 画像服务只读自己的业务表。远程依赖用本机内存接口，工具请求必须来自对话进程。
 */
import { createHash, randomUUID } from "node:crypto";
import { conversations } from "@jiaoji/agent/db";
import { users } from "@jiaoji/identity/db";
import { type Db } from "@jiaoji/db";
import { PROFILE_ROLE, roleStatements } from "@jiaoji/db/roles";
import { createTestDb } from "@jiaoji/db/testing";
import {
  EVENT_INTERNAL,
  IDENTITY_INTERNAL,
  PROFILE_INTERNAL,
  SIGNUP_INTERNAL,
  type ToolConversation,
} from "@jiaoji/schema";
import { internalClient, internalHandler } from "@jiaoji/service-kit";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createIdentityApi } from "@jiaoji/identity/account/public";
import { createEventApi, createSignupApi } from "./support/local/events";
import { createProfileService, createProfileTools } from "./support/local/profile";
import { createProfileServiceApp } from "@jiaoji/profile/main";

const token = "p".repeat(32);
const origin = "http://web.test";
const agent = randomUUID();
const api = randomUUID();
const hash = (value: string) => createHash("sha256").update(value).digest("hex");

function fixture(db: Db, peers: Hono, named: boolean) {
  const callers = named
    ? { api: hash(api), agent: hash(agent), assistant: hash(token) }
    : undefined;
  return createProfileServiceApp({
    db,
    origin,
    identityUrl: "http://identity.test",
    eventUrl: "http://event.test",
    contactUrl: "http://contact.test",
    fileUrl: "http://file.test",
    token,
    callers,
    fetch: (async (input, init) => {
      const url = new URL(String(input));
      const name = url.pathname.split("/")[2];
      const host = name === "signup" ? "event" : name === "material" ? "file" : name;
      expect(url.hostname).toBe(host + ".test");
      return peers.request(url.href, init);
    }) as typeof fetch,
  });
}

let core: Awaited<ReturnType<typeof createTestDb>>;
let own: Awaited<ReturnType<typeof createTestDb>>;
let app: ReturnType<typeof createProfileServiceApp>;
const alice = randomUUID();

async function prepareProfiles() {
  core = await createTestDb();
  own = await createTestDb();
  for (const target of [core, own]) {
    await (target.db as unknown as Db)
      .insert(users)
      .values({ id: alice, displayName: "甲", handle: "alice" });
  }
  for (const statement of roleStatements) await own.pg.exec(statement);
  await own.pg.exec(`SET ROLE ${PROFILE_ROLE}`);

  const peers = new Hono();
  const coreDb = core.db as unknown as Db;
  const identity = internalHandler(
    IDENTITY_INTERNAL,
    createIdentityApi(coreDb, async (request) => request.headers.get("Cookie")),
    token,
  );
  const events = internalHandler(EVENT_INTERNAL, createEventApi(coreDb), token);
  peers.post("/internal/identity/:method", (c) => identity(c.req.param("method"), c.req.raw));
  peers.post("/internal/event/:method", (c) => events(c.req.param("method"), c.req.raw));
  const signups = internalHandler(SIGNUP_INTERNAL, createSignupApi(coreDb), token);
  peers.post("/internal/signup/:method", (c) => signups(c.req.param("method"), c.req.raw));
  app = fixture(own.db as unknown as Db, peers, true);
}

const reader = () =>
  internalClient("profile", PROFILE_INTERNAL, {
    url: "http://profile",
    token: "api." + api,
    fetch: (async (input, init) => app.request(String(input), init)) as typeof fetch,
  });

async function verifyIsolatedDraft() {
  const response = await app.request("/api/me/profile/draft", {
    headers: { Cookie: alice },
  });
  expect(response.status).toBe(200);
  const view = (await response.json()) as { profile: { owner: { displayName: string } } };
  expect(view.profile.owner.displayName).toBe("甲");
  await expect(own.pg.query("select * from identity.users")).rejects.toThrow(/permission denied/);
}

async function verifyPublication() {
  const profiles = reader();
  expect(await profiles.publishedUserIds({ ids: [alice] })).toEqual({ ids: [], public_ids: [] });
  expect(await profiles.publishedAt({ user_id: alice })).toEqual({
    at: null,
    public_page: false,
  });
  await profiles.unpublish({ user_id: alice });
}

const interview: ToolConversation = {
  module: "profile",
  eventId: null,
  admissionId: null,
  userTexts: [],
  userTextCount: 0,
  latestUserAt: null,
};
const caller = "agent." + agent;
function readTool(credential: string, conversation?: ToolConversation, target = app) {
  const owner = { userId: alice, conversationId: randomUUID(), turn: 1, conversation };
  return target.request("/internal/tools/call", {
    method: "POST",
    headers: { authorization: "Bearer " + credential, "content-type": "application/json" },
    body: JSON.stringify({
      owner,
      namespace: "profile",
      name: "profile_get_context",
      input: { conversation: interview },
    }),
  });
}

async function verifyLocalTools() {
  const db = core.db as unknown as Db;
  const tools = createProfileTools(db, createProfileService(db));
  const propose = tools.find((tool) => tool.definition.name === "profile_propose")!;
  const text = "我画过一张步行地图";
  const conversation = { ...interview, userTexts: [text], userTextCount: 1 };
  const ops = [
    { op: "add", block: "experience", text, origin: "said", quote: text, value: { title: text } },
  ];
  const invoke = (conversationId: string) =>
    propose.run(
      { userId: alice, conversationId, turn: 1, conversation },
      { ops },
      {
        emitUi: async () => randomUUID(),
      },
    );
  for (const patch of [
    { userId: randomUUID() },
    { module: "event" },
    { deletedAt: new Date() },
    { eventId: randomUUID() },
    { state: { profileAdmission: randomUUID() } },
  ]) {
    const id = randomUUID();
    await db.insert(conversations).values({ id, userId: alice, module: "profile", ...patch });
    await expect(invoke(id)).rejects.toMatchObject({ code: "forbidden" });
  }
  const id = randomUUID();
  await db.insert(conversations).values({ id, userId: alice, module: "profile" });
  expect(await invoke(id)).toMatchObject({ applied: [{ needs_confirm: true }], rejected: [] });
}

describe("画像服务单独部署", () => {
  beforeAll(prepareProfiles, 90_000);
  afterAll(async () => {
    await core?.pg.close();
    await own?.pg.close();
  });
  it("受限账号下打开草稿：名片来自 identity，账号表一行都读不到", verifyIsolatedDraft);
  it("别的服务经内部接口读发布状态", verifyPublication);
  it("本地替身也核对本人、访谈和入场记录，不能靠调用者附带的原话确认", verifyLocalTools);
  it("只有具名对话进程能传来核对过的画像访谈，不从模型参数补充身份", async () => {
    for (const id of [token, "api." + api, "assistant." + token, "agent." + token])
      expect((await readTool(id, interview)).status).toBe(401);
    const unnamed = fixture(own.db as unknown as Db, new Hono(), false);
    expect((await readTool(token, interview, unnamed)).status).toBe(401);
    expect((await readTool(caller)).status).toBe(422);
    expect((await readTool(caller, { ...interview, module: "event" })).status).toBe(422);
    const result = await readTool(caller, interview);
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({ output: { value: { draft: [] } }, directives: [] });
    await expect(own.pg.query("select * from agent.messages")).rejects.toThrow(/permission denied/);
  });
});
