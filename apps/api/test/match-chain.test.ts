import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { toolCalls } from "@jiaoji/agent/db";
import { capabilityCalls } from "@jiaoji/assistant/db";
import { createTestDb } from "@jiaoji/db/testing";
import type { Db } from "@jiaoji/db";
import { createApp } from "@jiaoji/server";
import { createMatchModule } from "@jiaoji/match";
import { ids, setup, matchGateway } from "./support/match-chain";

it("暴露 match.* 和 ui.* 工具，名称与契约一致", () => {
  const { tools } = setup();
  expect([...tools.keys()].toSorted()).toEqual(
    [
      "match_event_info",
      "match_ask_about",
      "match_browse",
      "match_compare",
      "match_feedback",
      "match_find",
      "match_get_person",
      "match_introduce",
      "ui_ask",
      "ui_ask_choice",
      "ui_confirm_facts",
      "ui_focus_block",
      "ui_open_assessment",
      "ui_open_contact_settings",
      "ui_compare_people",
      "ui_open_person",
      "ui_request_upload",
      "ui_set_stage",
      "ui_show_need",
      "ui_show_people",
      "ui_show_preview",
      "ui_show_shortlist",
      "ui_show_skills",
    ].toSorted(),
  );
});

it("match.find：服务端把简卡直接推进对话，联系方式不进模型也不进卡片", async () => {
  const { call, directives, sent } = setup();
  const result = await call("match_find", {
    query: "想找强力的、技能能和我匹配的队友，我的电话 13900001111",
    about_me: "我擅长做 MR，邮箱 a@b.com",
  });
  expect(result.status).toBe("ok");
  expect(result.event).toMatchObject({
    title: "AI 产品共创活动",
    audience: "AI 与产品实践者",
    match_goals: ["组队共创"],
  });
  expect(result.people.length).toBeGreaterThan(0);
  expect(result.people[0]).toMatchObject({ angle: "补你缺的", fit: "direct" });
  expect(result.people.every((p: { reason?: string }) => p.reason)).toBe(true);
  expect(directives).toHaveLength(1);
  expect(directives[0]).toMatchObject({
    tool: "ui.show_people",
    args: { run_id: result.run_id },
  });
  const everything = JSON.stringify({ result, directives, sent });
  expect(everything).not.toMatch(/13812345678|13900001111|a@b\.com/u);
});

it("发布页只进入界面，不进入 AI 工具返回值和模型输入", async () => {
  const { call, directives, sent } = setup({ withPage: true });
  const found = await call("match_find", { query: "找个能和我做 MR 的队友" });
  const browse = await call("match_browse", {});
  const detail = await call("match_get_person", { id: ids.algo });
  expect(JSON.stringify(directives)).toContain("仅供界面查看");
  expect(browse.people.length).toBeGreaterThan(0);
  expect(detail.brief.id).toBe(ids.algo);
  expect(JSON.stringify({ found, browse, detail, sent })).not.toContain("仅供界面查看");
});

it("无匹配画像时明确说明 0 不代表无人报名，并返回活动信息", async () => {
  const { call } = setup({ empty: true });
  const result = await call("match_find", { query: "想认识做硬件的人" });
  expect(result.status).toBe("empty");
  expect(result.matchable_profile_count).toBe(0);
  expect(result.empty_reason).toContain("不代表活动无人报名");
  expect(result.event.title).toBe("AI 产品共创活动");
});

it("match.event_info：分别返回报名人数与可推荐画像数", async () => {
  const { call } = setup();
  await expect(call("match_event_info", {})).resolves.toMatchObject({
    title: "AI 产品共创活动",
    starts_at: "12月18日（周五）下午2:00",
    ends_at: "12月18日（周五）下午5:30",
    location: "上海市徐汇区",
    registered_count: 4,
    discoverable_count: 3,
  });
});

it("match.get_person：详情里是 TA 自己写的事实，联系方式已遮蔽；找过之后带逐条对照", async () => {
  const { call } = setup();
  const before = await call("match_get_person", { id: ids.mr });
  expect(before.coverage).toBeUndefined();
  expect(JSON.stringify(before)).not.toMatch(/13812345678/u);
  await call("match_find", { query: "找 MR 队友", about_me: "我擅长做 MR" });
  const after = await call("match_get_person", { id: ids.mr });
  expect(after.coverage?.length).toBeGreaterThan(0);
  expect(after.brief.reason).toBeTruthy();
  expect(
    await call("match_get_person", { id: "00000000-0000-4000-8000-00000000ffff" }),
  ).toMatchObject({
    error: expect.any(String),
  });
});

it("人物与对话属于不同活动时不能读到详情或发布页", async () => {
  const { call } = setup({ differentEvent: true, withPage: true });
  const detail = await call("match_get_person", { id: ids.mr });
  expect(detail).toEqual({ error: expect.any(String) });
});

it("match.browse + ui.show_people：先看一批简卡，再挑几位展示；陌生的 id 不会生成卡片", async () => {
  const { call, directives } = setup();
  const list = await call("match_browse", { tag: "MR", limit: 8, offset: 0 });
  expect(list.total).toBe(3);
  expect(list.meaning).toContain("报名人数另计");
  expect(list.event.title).toBe("AI 产品共创活动");
  expect(list.people[0].name).toBe("林夏");
  expect(list.people.map((person: { id: string }) => person.id).sort()).toEqual(
    [ids.mr, ids.algo, ids.design].sort(),
  );
  const other = await call("match_browse", { text: "设计", limit: 1, offset: 0 });
  expect(other).toMatchObject({ total: 3, people: [{ id: ids.design }] });
  expect((await call("match_browse", { text: "木工雕刻" })).total).toBe(3);
  const shown = await call("ui_show_people", { ids: [ids.mr, ids.algo], title: "你问到的两位" });
  expect(shown).toEqual({ directive_id: "d1", delivered: true });
  expect(directives.at(-1)).toMatchObject({
    tool: "ui.show_people",
    args: { title: "你问到的两位", people: [{ name: "林夏" }, { name: "周衍" }] },
  });
  const none = await call("ui_show_people", { ids: ["00000000-0000-4000-8000-00000000ffff"] });
  expect(none.error).toBeTruthy();
  expect(directives).toHaveLength(1);
});

it("ui.open_person：在对话中间打开详情；ui.ask_choice：出选择题", async () => {
  const { call, directives } = setup();
  await call("ui_open_person", { id: ids.algo, focus: "f_al1" });
  expect(directives.at(-1)).toMatchObject({
    tool: "ui.open_person",
    args: { person: { name: "周衍" }, focus: "f_al1" },
  });
  await call("ui_ask_choice", {
    question: "接下来想怎么做？",
    options: [{ label: "再看看别的" }, { label: "我想认识第 1 位" }],
  });
  expect(directives.at(-1)).toMatchObject({
    tool: "ui.ask_choice",
    args: { question: "接下来想怎么做？", multi: false, allow_other: true },
  });
  await expect(
    call("ui_ask_choice", { question: "x", options: [{ label: "只有一个" }] }),
  ).rejects.toThrow();
});

it("match.ask_about / compare：回答由服务端核对后返回", async () => {
  const ok = setup();
  expect(await ok.call("match_ask_about", { ids: [ids.mr], question: "擅长什么" })).toMatchObject({
    grounded: true,
    answer: expect.stringContaining("Unity"),
  });
  expect(await ok.call("match_compare", { ids: [ids.mr, ids.algo] })).toMatchObject({
    grounded: true,
  });
});

it("match.ask_about：核对失败只引用所问者的原文，同场详情仍能认人", async () => {
  const { call, sent, directives } = setup({ unsupported: true });
  const fallback = await call("match_ask_about", { ids: [ids.mr], question: "擅长什么" });
  expect(fallback.grounded).toBe(false);
  expect(fallback.answer).toContain("全国一等奖（获奖作品：万象元伴 AI+MR 空间计算系统）");
  expect(fallback.answer).not.toMatch(/林夏|第\s*[一1１]\s*位|适合带你|ICPC|13812345678/u);
  const drafts = sent.filter((request) => request.label === "追问回答");
  expect(drafts).toHaveLength(2);
  expect(JSON.stringify(drafts)).not.toMatch(/林夏|13812345678/u);

  await call("ui_open_person", { id: ids.mr, focus: "f_mr1" });
  expect(directives.at(-1)).toMatchObject({
    tool: "ui.open_person",
    args: { person: { id: ids.mr, name: "林夏" }, focus: "f_mr1" },
  });
});

it("match.feedback：已认识的人不再出现，助手只能打开已交付成员的申请窗口", async () => {
  const { call, directives } = setup({ delivered: true });
  expect(await call("match_introduce", { id: ids.algo })).toHaveProperty("error");
  expect(directives).toHaveLength(0);
  const first = await call("match_find", { query: "找 MR 队友" });
  const names = first.people.map((p: { id: string }) => p.id);
  expect(names).toContain(ids.mr);
  expect(
    await call("match_feedback", { run_id: first.run_id, kind: "known", ids: [ids.mr] }),
  ).toEqual({ ok: true });
  const second = await call("match_find", { query: "找 MR 队友" });
  expect(second.people.map((p: { id: string }) => p.id)).not.toContain(ids.mr);
  const selected = second.people.find((row: { id: string }) => row.id === ids.algo);
  expect(selected.recommendation_id).toBeTruthy();
  await expect(call("match_introduce", { id: ids.algo, note: "替我发出" })).rejects.toThrow();
  expect(await call("match_introduce", { id: ids.algo })).toEqual({ status: "opened" });
  expect(directives.at(-1)).toMatchObject({
    tool: "ui.open_person",
    args: {
      person: { name: "周衍", recommendation_id: selected.recommendation_id },
      application: true,
    },
  });
  expect(directives.at(-1)).not.toHaveProperty("args.intro_draft");
  expect(
    await call("match_feedback", {
      run_id: "00000000-0000-4000-8000-00000000ffff",
      kind: "swap",
    }),
  ).toMatchObject({
    error: expect.any(String),
  });
});

it("ui.show_skills 只传本场对话目标，不能带原话或自行指定人数", async () => {
  const { call, directives, owner } = setup({ delivered: true });
  await call("match_find", { query: "找 MR 队友" });
  for (const choice of [
    { kind: "person", person_id: ids.algo },
    { kind: "pair", person_id: ids.algo },
    { kind: "event" },
  ]) {
    expect(await call("ui_show_skills", choice)).toEqual({ directive_id: "d1", delivered: true });
    expect(directives.at(-1)).toEqual({
      directive_id: "d1",
      tool: "ui.show_skills",
      args: { ...choice, event_id: owner.eventId, conversation_id: owner.conversationId },
    });
  }
  await expect(call("ui_show_skills", { kind: "event", count: 4 })).rejects.toThrow();
  expect(await call("ui_show_skills", { kind: "person", person_id: ids.me })).toHaveProperty(
    "error",
  );
  expect(directives).toHaveLength(4);
});
it("ui.compare_people：按这次找人的判断标准并排对比，没评过的格子为空", async () => {
  const { call, directives } = setup();
  await call("match_find", { query: "找 MR 队友", about_me: "我擅长做 MR" });
  const shown = await call("ui_compare_people", { ids: [ids.mr, ids.design], focus: "获奖" });
  expect(shown.delivered).toBe(true);
  const table = directives.at(-1) as {
    tool: string;
    args: { people: { name: string }[]; rows: { cells: unknown[] }[]; focus?: string };
  };
  expect(table.tool).toBe("ui.compare_people");
  expect(table.args.people.map((p) => p.name)).toEqual(["林夏", "何晴"]);
  expect(table.args.focus).toBe("获奖");
  expect(table.args.rows.length).toBeGreaterThan(0);
  expect(table.args.rows.every((r) => r.cells.length === 2)).toBe(true);
  expect(JSON.stringify(table)).not.toMatch(/13812345678/u);
  expect((await call("ui_compare_people", { ids: [ids.mr, ids.mr] })).error).toBeTruthy();
});

it("ui.show_need：展示这次理解的目标和判断标准；没找过时告诉 AI 先找", async () => {
  const { call, directives } = setup();
  expect((await call("ui_show_need", {})).error).toContain("match.find");
  const found = await call("match_find", { query: "找 MR 队友", about_me: "我擅长做 MR" });
  await call("ui_show_need", { run_id: found.run_id });
  expect(directives.at(-1)).toMatchObject({
    tool: "ui.show_need",
    args: {
      run_id: found.run_id,
      query: "找 MR 队友",
      goal: "找强力的 MR 队友拿奖",
      angles: [
        {
          label: "补你缺的",
          criteria: [
            { text: "有可核对的获奖或成果", importance: "must" },
            { text: "技能能补上 MR 的短板", importance: "important" },
          ],
        },
      ],
    },
  });
});

it("ui.show_shortlist：只保留本人标记的人，申请窗不产生对话草稿，换对话后为空", async () => {
  const { call, directives, owner, tools } = setup({ delivered: true });
  const { run_id } = await call("match_find", { query: "找 MR 队友", about_me: "我擅长做 MR" });
  await call("match_feedback", { run_id, kind: "interested", ids: [ids.algo] });
  expect(await call("match_introduce", { id: ids.algo })).toEqual({ status: "opened" });
  await call("ui_show_shortlist", {});
  expect(directives.at(-1)).toMatchObject({
    tool: "ui.show_shortlist",
    args: {
      people: [{ name: "周衍" }],
      drafts: [],
    },
  });
  const elsewhere = { ...owner, conversationId: "00000000-0000-4000-8000-0000000000c9" };
  const ctx = {
    emitUi: async (card: unknown) => {
      expect(card).toEqual({ tool: "ui.show_shortlist", args: { people: [], drafts: [] } });
      return "x";
    },
  };
  const empty = (await tools.get("ui_show_shortlist")!.run(elsewhere, {}, ctx)) as {
    delivered: boolean;
  };
  expect(empty.delivered).toBe(true);
});
async function app() {
  const { service, call } = setup();
  await call("match_find", { query: "找 MR 队友", about_me: "我擅长做 MR" });
  const { app: hono } = createApp([
    createMatchModule(service, async (request) =>
      request.headers.get("authorization") === "Bearer ok" ? ids.me : null,
    ),
  ]);
  return hono;
}
const get = (path: string, token = "ok") =>
  new Request(`http://x/api${path}`, { headers: { authorization: `Bearer ${token}` } });

describe("找人接入主链路：REST 详情", () => {
  it("点开简卡：返回详情，带这次对话里的逐条对照", async () => {
    const hono = await app();
    const conversation = "00000000-0000-4000-8000-0000000000c1";
    const response = await hono.request(
      get(`/match/people/${ids.mr}?conversation=${conversation}`),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const body = (await response.json()) as {
      brief: { name: string };
      facts: unknown[];
      coverage?: unknown[];
    };
    expect(body.brief.name).toBe("林夏");
    expect(body.facts.length).toBeGreaterThan(0);
    expect(body.coverage?.length).toBeGreaterThan(0);
    expect(JSON.stringify(body)).not.toMatch(/13812345678/u);
  });

  it("没登录 401；别人的对话读不到对照；不存在的人 404", async () => {
    const hono = await app();
    expect((await hono.request(get(`/match/people/${ids.mr}`, "no"))).status).toBe(401);
    const other = await hono.request(
      get(`/match/people/${ids.mr}?conversation=00000000-0000-4000-8000-0000000000c2`),
    );
    expect(((await other.json()) as { coverage?: unknown }).coverage).toBeUndefined();
    expect(
      (await hono.request(get("/match/people/00000000-0000-4000-8000-00000000ffff"))).status,
    ).toBe(404);
    expect((await hono.request(get("/match/people/not-a-uuid"))).status).toBe(400);
  });
});
describe("找人接入主链路：经过 MCP 网关", () => {
  let memory: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    memory = await createTestDb();
  }, 60_000);
  afterAll(async () => memory?.pg.close());

  it("委派有效时，match_find 的卡片作为 ui.directive 进入这一轮的事件流；无委派被拒绝", async () => {
    const db = memory.db as unknown as Db;
    const { call, runId, events, grant, eventId, conversationId } = await matchGateway(db);
    const find = () => call("match_find", { query: "找 MR 队友", about_me: "我擅长做 MR" });
    const refusal = { isError: true, content: [{ text: expect.stringContaining("委派") }] };
    await expect(find()).resolves.toMatchObject(refusal);
    expect(events).toHaveLength(0);
    await grant();
    const result = await find();
    expect(result.isError).toBe(false);
    const found = JSON.parse(result.content[0]!.text) as { run_id: string };
    expect(found).toMatchObject({
      status: "ok",
      run_id: expect.any(String),
      conclusion: { kind: "people" },
    });
    await expect(find()).resolves.toMatchObject(refusal);
    const tool = "match.find";
    const people = expect.arrayContaining([expect.objectContaining({ id: ids.mr })]);
    const card = { tool: "ui.show_people", args: { run_id: found.run_id, people } };
    expect(events).toMatchObject([
      { type: "tool.started", data: { tool } },
      { type: "ui.directive", data: card },
      { type: "tool.finished", data: { tool, ok: true } },
    ]);
    expect(await db.select().from(toolCalls)).toMatchObject([{ runId, seq: 1, tool, ok: true }]);
    expect(await db.select().from(capabilityCalls)).toMatchObject([
      { conversationId, eventId, capability: "people.find", tool, outcome: "ok" },
    ]);
  });
});
