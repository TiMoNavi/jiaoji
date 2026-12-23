/**
 * 对话单独部署：agent 在只能访问对话表的数据库角色下跑；别的模块经内部接口读写对话，
 * 它们的 AI 工具经内部接口调用，卡片由 agent 这边推送。
 */
import { randomUUID } from "node:crypto";
import { users } from "@jiaoji/identity/db";
import { type Db } from "@jiaoji/db";
import { AGENT_ROLE, roleStatements } from "@jiaoji/db/roles";
import { createTestDb } from "@jiaoji/db/testing";
import { AGENT_INTERNAL, TOOL_INTERNAL } from "@jiaoji/schema";
import { internalClient, internalHandler } from "@jiaoji/service-kit";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { remoteConversations } from "@jiaoji/server";
import { createAgentApi } from "@jiaoji/agent/public";
import { type AgentTool } from "@jiaoji/server";
import { createToolApi, remoteTools } from "@jiaoji/server";

const token = "t".repeat(32);
const via = (app: Hono): typeof fetch =>
  (async (input, init) => app.request(String(input), init)) as typeof fetch;

describe("对话服务单独部署", () => {
  let own: Awaited<ReturnType<typeof createTestDb>>;
  let chats: ReturnType<typeof remoteConversations>;
  const alice = randomUUID();

  beforeAll(async () => {
    own = await createTestDb();
    const db = own.db as unknown as Db;
    await db.insert(users).values({ id: alice, displayName: "甲", ageBand: "adult" });
    for (const statement of roleStatements) await own.pg.exec(statement);
    await own.pg.exec(`SET ROLE ${AGENT_ROLE}`);
    const app = new Hono();
    const handle = internalHandler(AGENT_INTERNAL, createAgentApi(db), token);
    app.post("/internal/agent/:method", (c) => handle(c.req.param("method"), c.req.raw));
    chats = remoteConversations(
      internalClient("agent", AGENT_INTERNAL, { url: "http://agent", token, fetch: via(app) }),
    );
  }, 90_000);

  afterAll(async () => {
    await own?.pg.close();
  });

  it("受限账号下，别的服务经内部接口建对话、绑活动、解绑", async () => {
    const eventId = randomUUID();
    const { id } = await chats.create(alice, "event", eventId);
    expect(await chats.find(alice, id, "event")).toEqual({ id, eventId });
    expect(await chats.find(alice, id, "profile")).toBeNull();
    expect(await chats.bindEvent(id, randomUUID())).toBe(eventId);
    await chats.unbindEvent(eventId);
    expect(await chats.eventId(id)).toBeNull();
    expect(await chats.userTexts(id)).toEqual([]);
    expect(await chats.latestUserAt(id)).toBeNull();
    await expect(own.pg.query("select * from identity.users")).rejects.toThrow(/permission denied/);
  });
});

describe("跨进程的 AI 工具", () => {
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
      url: "http://core",
      token,
      fetch: via(app),
    });
  };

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
    const down = internalClient("tools", TOOL_INTERNAL, {
      url: "http://down",
      token,
      fetch: (async () => Promise.reject(new Error("连不上"))) as typeof fetch,
    });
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
