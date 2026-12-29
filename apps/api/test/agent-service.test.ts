/**
 * 对话模块使用自己的受限数据库角色。入口只能核对本人的会话，
 * 其他模块提供远程 AI 工具，卡片由对话模块推送。
 */
import { createHash, randomUUID } from "node:crypto";
import { users } from "@jiaoji/identity/db";
import { type Db } from "@jiaoji/db";
import { AGENT_ROLE, PROFILE_ROLE, roleStatements } from "@jiaoji/db/roles";
import { createTestDb } from "@jiaoji/db/testing";
import { AGENT_INTERNAL, TOOL_INTERNAL } from "@jiaoji/schema";
import { internalClient, internalHandler } from "@jiaoji/service-kit";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAgentApi, createConversations } from "@jiaoji/agent/public";
import { createDialogueServices } from "@jiaoji/agent/compose";
import { createAgentStore } from "@jiaoji/agent/store";
import { createProfileServiceApp } from "@jiaoji/profile/main";
import { type AgentTool } from "@jiaoji/server";
import { createToolApi, remoteTools } from "@jiaoji/server";

const token = "t".repeat(32);
const via = (app: Hono): typeof fetch =>
  (async (input, init) => app.request(String(input), init)) as typeof fetch;

function interviewProfile(db: Db, userId: string, credential: string) {
  const reached: string[] = [];
  const app = createProfileServiceApp({
    db,
    token: randomUUID(),
    callers: { agent: createHash("sha256").update(credential).digest("hex") },
    origin: "https://workshop.example.invalid",
    identityUrl: "http://identity",
    contactUrl: "http://contact",
    eventUrl: "http://event",
    fileUrl: "http://file",
    fetch: async (input) => {
      const url = String(input);
      reached.push(url);
      if (url === "http://event/internal/signup/currentEvent")
        return Response.json({ event_id: null });
      if (url === "http://identity/internal/identity/cards") {
        const cards = [
          {
            id: userId,
            displayName: "纸桥向导",
            handle: null,
            status: "active",
            avatarUpdatedAt: null,
          },
        ];
        return Response.json({ cards });
      }
      throw Error("画像不应回查对话");
    },
  });
  return { app, reached };
}

async function interviewTurn(db: Db, userId: string, text: string) {
  const store = createAgentStore(db);
  const conversationId = randomUUID(),
    runId = randomUUID();
  await store.create(conversationId, userId, "profile");
  await store.begin({
    userId,
    conversationId,
    runId,
    messageId: randomUUID(),
    model: "fixture",
    content: text,
  });
  const ctx = {
    emitUi: async () => randomUUID(),
    turn: {
      runId,
      current: async () => true,
      claimDraft: async () => false,
      admissionId: undefined,
    },
  };
  const owner = { userId, conversationId, turn: 1 };
  return { owner, ctx };
}

async function profileHandoff(db: Db, profileDb: Db) {
  const key = randomUUID(),
    userId = randomUUID();
  const { app, reached } = interviewProfile(profileDb, userId, key);
  const { tools } = createDialogueServices({
    db,
    token: "agent." + key,
    eventUrl: "http://event",
    profileUrl: "http://profile",
    toolUrls: ["http://profile"],
    fetch: via(app),
  });
  const actual = "我搭过一座纸桥。";
  const { owner, ctx } = await interviewTurn(db, userId, actual);
  const proposal = (await tools()).find(({ auditName }) => auditName === "profile.propose")!;
  const ops = [actual, "我设计过一栋建筑。"].map((text) => ({
    op: "add",
    block: "experience",
    text,
    origin: "said",
    quote: text,
    value: { title: text },
  }));
  await expect(
    proposal.run({ ...owner, userId: randomUUID() }, { ops }, ctx),
  ).rejects.toMatchObject({ code: "forbidden" });
  const saved = await proposal.run(owner, { ops }, ctx);
  expect(saved).toMatchObject({
    applied: [{ index: 0 }, { index: 1, needs_confirm: true }],
    rejected: [],
  });
  expect(saved).not.toHaveProperty("applied.0.needs_confirm");
  expect(reached.every((url) => !url.includes("/internal/agent/"))).toBe(true);
}

it("两个受限账号用正式画像工具核对本人原话，画像服务没有对话库权限", async () => {
  const agent = await createTestDb();
  const profile = await createTestDb();
  try {
    for (const target of [agent, profile]) {
      for (const statement of roleStatements) await target.pg.exec(statement);
    }
    await agent.pg.exec(`SET ROLE ${AGENT_ROLE}`);
    await profile.pg.exec(`SET ROLE ${PROFILE_ROLE}`);
    await profileHandoff(agent.db as unknown as Db, profile.db as unknown as Db);
    await expect(profile.pg.query("select * from agent.messages")).rejects.toThrow(
      /permission denied/,
    );
    await expect(agent.pg.query("select * from profile.facts")).rejects.toThrow(
      /permission denied/,
    );
  } finally {
    await agent.pg.close();
    await profile.pg.close();
  }
}, 90000);

function agentReader(db: Db) {
  const app = new Hono();
  const contract = { find: AGENT_INTERNAL.find };
  const handle = internalHandler(contract, createAgentApi(db), token);
  app.post("/internal/agent/find", (c) => handle("find", c.req.raw));
  return internalClient("agent", contract, { url: "http://agent", token, fetch: via(app) });
}

describe("对话模块的受限账号", () => {
  let own: Awaited<ReturnType<typeof createTestDb>>;
  let chats: ReturnType<typeof createConversations>;
  let api: ReturnType<typeof agentReader>;
  const alice = randomUUID();

  beforeAll(async () => {
    own = await createTestDb();
    const db = own.db as unknown as Db;
    await db.insert(users).values({ id: alice, displayName: "甲" });
    for (const statement of roleStatements) await own.pg.exec(statement);
    await own.pg.exec(`SET ROLE ${AGENT_ROLE}`);
    chats = createConversations(db);
    api = agentReader(db);
  }, 90_000);

  afterAll(async () => own?.pg.close());

  it("受限账号下建对话、绑活动、解绑，入口只能查本人指定模块的会话", async () => {
    const eventId = randomUUID();
    const { id } = await chats.create(alice, "event", eventId);
    expect(await chats.find(alice, id, "event")).toEqual({ id, eventId });
    expect(await chats.find(alice, id, "profile")).toBeNull();
    const input = { user_id: alice, id, module: "event" as const };
    expect(await api.find(input)).toEqual({ conversation: { id, event_id: eventId } });
    expect(await api.find({ ...input, user_id: randomUUID() })).toEqual({ conversation: null });
    expect(await api.find({ ...input, module: "profile" })).toEqual({ conversation: null });
    expect(await chats.bindEvent(id, randomUUID())).toBe(eventId);
    await chats.unbindEvent(eventId);
    expect(await chats.eventId(id)).toBeNull();
    expect(await chats.userTexts(id)).toEqual([]);
    expect(await chats.latestUserAt(id)).toBeNull();
    await expect(own.pg.query("select * from identity.users")).rejects.toThrow(/permission denied/);
    await expect(own.pg.query("select * from assistant.assistants")).rejects.toThrow(
      /permission denied/,
    );
  });
});

const card: AgentTool = {
  namespace: "profile",
  auditName: "profile.card",
  definition: { name: "profile_card", inputSchema: { type: "object", properties: {} } },
  async run(owner, input, ctx) {
    const directive_id = await ctx!.emitUi({ tool: "ui.open_contact_settings", args: {} });
    return { directive_id, user: owner.userId, input };
  },
};
const provider = () => {
  const app = new Hono();
  const handle = internalHandler(TOOL_INTERNAL, createToolApi([card]), token);
  app.post("/internal/tools/:method", (c) => handle(c.req.param("method"), c.req.raw));
  return internalClient("tools", TOOL_INTERNAL, {
    url: "http://profile",
    token,
    fetch: via(app),
  });
};

const down = internalClient("tools", TOOL_INTERNAL, {
  url: "http://down",
  token,
  fetch: (async () => Promise.reject(new Error("连不上"))) as typeof fetch,
});

describe("跨进程的 AI 工具", () => {
  it("工具定义照搬；执行在提供方，卡片在调用方推送并换成真实编号", async () => {
    const [tool] = await remoteTools([provider()])();
    expect(tool).toMatchObject({ namespace: "profile", auditName: "profile.card" });
    expect(tool!.definition).toEqual(card.definition);
    const emitted: unknown[] = [];
    const owner = { userId: randomUUID(), conversationId: randomUUID(), turn: 1 };
    const output = await tool!.run(
      owner,
      { a: 1 },
      {
        async emitUi(directive) {
          emitted.push(directive);
          return "real-id";
        },
      },
    );
    expect(emitted).toEqual([{ tool: "ui.open_contact_settings", args: {} }]);
    expect(output).toEqual({ directive_id: "real-id", user: owner.userId, input: { a: 1 } });
  });

  it("一个服务问不到时不影响别的；问到过的沿用上次清单", async () => {
    let clock = 0;
    let broken = false;
    const real = provider();
    const flaky = {
      ...real,
      list: (input: Record<string, never>) =>
        broken ? Promise.reject(new Error("连不上")) : real.list(input),
    };
    const load = remoteTools([down, flaky], { now: () => clock });
    expect((await load()).map((tool) => tool.definition.name)).toEqual(["profile_card"]);
    broken = true;
    clock = 120_000;
    expect((await load()).map((tool) => tool.definition.name)).toEqual(["profile_card"]);
  });
});
