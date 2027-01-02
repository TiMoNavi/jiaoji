import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import {
  ProfileFirstStep,
  type ProposeResult,
  type ToolConversation,
  type ToolOwner,
} from "@jiaoji/schema";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { builderSessions } from "../src/db";
import { academic, casual, interviewEvents, now, paper } from "./interview-events";

let storage: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let room: ReturnType<typeof interviewEvents>;
beforeAll(async () => {
  storage = await createTestDb();
  db = storage.db as unknown as Db;
}, 60_000);
beforeEach(() => {
  room = interviewEvents(db);
});
afterAll(async () => storage?.pg.close());

const step = async (id: string, data?: unknown) =>
  ProfileFirstStep.parse(await room.read("first-step?event_id=" + id, data ? "PUT" : "GET", data));
const selection = (event_id?: string) =>
  room.api.interviewSelection({ user_id: room.user, event_id });
const context = (id: string) => room.tool(id, "profile_get_context");
const choose = (card: string, id: string, label: string) =>
  room.send("cards/" + card + "/pick?event_id=" + id, "POST", { choices: [label] });
const purpose = "交流步行地图的调研方法";

it("同一人多场交替打开，清单和提示跟本人选择，旧绑定和通用进度不变", async () => {
  await room.service.bindEvent(room.user, academic);
  const [first, second] = await Promise.all([
    room.draft(academic),
    room.draft(casual.toUpperCase()),
  ]);
  expect(first.event?.id).toBe(academic);
  expect(second.event?.id).toBe(casual);
  expect(second.profile_progress).toEqual(first.profile_progress);
  expect(first.checklist.entries[0]?.key).toBe("headline");
  expect(second.checklist.entries[0]?.key).toBe("interests");
  expect((await step(casual)).prompt).toContain("兴趣");
  expect((await step(academic)).prompt).toContain("研究");
  expect(await context(casual)).toMatchObject({ lens_kind: "casual", event: { id: casual } });
  expect(await room.read("draft")).toMatchObject({ lens: "academic", event: { id: academic } });
  expect(room.defaultEvent).not.toHaveBeenCalled();
  const revised = room.contexts.get(casual)!;
  revised.title = "新标题";
  revised.profile.lens.checklist = ["experience"];
  expect(await room.draft(casual)).toMatchObject({
    event: { title: "新标题" },
    checklist: { entries: [{ key: "experience" }] },
  });
});

it("快填、确认、发布、读者预览按本次活动。通用画像跨场复用，过期写入不能覆盖新版", async () => {
  const initial = await step(casual);
  const data = {
    draft_version: initial.draft_version,
    material_ids: [paper],
    interest: "徒步看云",
  };
  const saved = await step(casual, data);
  expect(saved.interest?.confirmed).toBe(false);
  expect((await step(academic)).interest).toEqual(saved.interest);
  const confirmed = await room.read("facts/confirm?event_id=" + casual, "POST", {
    facts: [saved.interest!.id],
  });
  expect(confirmed).toMatchObject({ lens: "casual", pending: [] });
  const release = await room.read("publish?event_id=" + casual, "POST", {
    request_id: randomUUID(),
    draft_version: (await room.draft(casual)).draft_version,
    public_page: true,
  });
  expect(release).toMatchObject({
    lens: "casual",
    public_profile: { lens: "casual", facts: [{ text: data.interest }] },
  });
  const other = await room.draft(academic);
  expect(other.profile.facts.map((f) => f.text)).toEqual([data.interest]);
  expect(other.lens).toBe("academic");
  expect((await room.send("first-step?event_id=" + academic, "PUT", data)).status).toBe(409);
  const preview = await room.read("preview?view=event&version=draft&event_id=" + casual);
  expect(preview).toMatchObject({ profile: { lens: "casual" } });
  expect((await room.service.published(room.user))?.lens).toBe("casual");
});

it("登录、参数、待审、移出或缺少本次入场凭据时都不能凭活动编号读取详情", async () => {
  const path = "draft?event_id=" + academic;
  expect((await room.send(path, "GET", undefined, null)).status).toBe(401);
  expect((await room.send(path + "&event_id=" + casual)).status).toBe(422);
  expect((await room.send("first-step?event_id=bad")).status).toBe(422);
  expect((await room.send(path, "GET", undefined, randomUUID())).status).toBe(403);
  room.entries.delete(academic);
  expect((await room.send(path)).status).toBe(403);
  expect(
    (
      await room.send("first-step?event_id=" + academic, "PUT", {
        material_ids: [],
        draft_version: 0,
      })
    ).status,
  ).toBe(403);
  expect((await room.send("publish?event_id=" + academic, "POST", {})).status).toBe(403);
  await expect(context(academic)).rejects.toMatchObject({ code: "forbidden" });
  room.signups.standing.mockResolvedValueOnce({
    standing: { role: "member", participant: true, onsite: false },
  });
  expect((await room.send(path)).status).toBe(403);
  room.entries.set(academic, room.entries.get(casual)!);
  expect((await room.send(path)).status).toBe(403);
  expect(room.eventContext).not.toHaveBeenCalled();
});

it("工具按对话原场次访问，卡片不能跨场点选，另一场的栏目与出处在返回后仍保留", async () => {
  const first = await room.ask(academic, purpose);
  const secondText = "沿着河岸更轻松地散步";
  const second = await room.ask(casual, secondText);
  expect((await choose(first, casual, purpose)).status).toBe(404);
  expect((await choose(first, academic, purpose)).status).toBe(200);
  const other = await room.draft(casual);
  expect(JSON.stringify(other)).not.toContain(purpose);
  expect(other.cards.map((card) => card.id)).toEqual([second]);
  expect((await choose(second, casual, secondText)).status).toBe(200);
  const original = await room.draft(academic);
  expect(original.profile.facts.map((f) => f.text)).toEqual([purpose]);
  expect(original.checklist.entries.find((e) => e.key === "purpose")?.count).toBe(1);
  const id = original.profile.facts[0]!.id;
  expect((await step(casual)).evidence.map((item) => item.id)).not.toContain(id);
  expect(
    (await room.send("facts/" + id + "?event_id=" + casual, "PATCH", { text: "不应写入" })).status,
  ).toBe(404);
  expect(JSON.stringify(await context(casual))).not.toContain(purpose);
  expect(JSON.stringify(await room.tool(casual, "profile_get_draft"))).not.toContain(purpose);
  expect(JSON.stringify(original)).not.toContain(room.entries.get(academic)!.admission_id);
  expect(JSON.stringify(original)).not.toContain(secondText);
});

it("来源不可核验的旧卡片不能在默认场次变化后当作通用卡片再次使用", async () => {
  const id = randomUUID();
  const legacy = { id, type: "ask", at: now, stage: "opening", questions: [{ question: purpose }] };
  await db.insert(builderSessions).values({ userId: room.user, cards: [legacy] });
  room.entries.get(casual)!.ended = true;
  expect((await room.draft(casual)).cards).toEqual([]);
  expect((await room.draft(academic)).cards).toEqual([]);
  expect((await choose(id, casual, purpose)).status).toBe(404);
  expect((await choose(id, academic, purpose)).status).toBe(404);
});

it("通用访谈已有的同名栏目不被活动改写，本场目的也不会变成公开的通用资料", async () => {
  room.entries.get(casual)!.ended = true;
  const prior = "想了解更多有意思的活动";
  const general = await room.ask(casual, prior);
  expect((await choose(general, casual, prior)).status).toBe(200);
  expect(JSON.stringify(await room.draft(academic))).not.toContain(prior);
  const card = await room.ask(academic, purpose);
  expect((await choose(card, academic, purpose)).status).toBe(200);
  const active = await room.draft(academic);
  expect(active.profile.facts).toMatchObject([
    { text: purpose, eventId: academic, audience: "event" },
  ]);
  const shared = await room.draft(casual);
  expect(shared.profile.facts.map((f) => f.text)).toEqual([prior]);
  expect(JSON.stringify(shared)).not.toContain(purpose);
});

it("退出再入场后沿用个人资料，不能恢复原轮次活动栏目、卡片或确认操作", async () => {
  const value = await step(academic, {
    draft_version: (await step(academic)).draft_version,
    material_ids: [paper],
    interest: "种薄荷",
  });
  const card = await room.ask(academic, purpose);
  expect((await choose(card, academic, purpose)).status).toBe(200);
  const old = room.entries.get(academic)!;
  expect(await selection(academic)).toEqual({ material_ids: [paper], event: old });
  room.entries.delete(academic);
  expect(await selection(academic)).toEqual({ material_ids: [], event: null });
  expect(await selection()).toEqual({ material_ids: [paper] });
  expect((await room.send("draft?event_id=" + academic)).status).toBe(403);
  const replacement = { ...old, admission_id: randomUUID() };
  room.entries.set(academic, replacement);
  expect((await step(academic)).interest).toEqual(value.interest);
  expect(await selection(academic)).toEqual({ material_ids: [paper], event: replacement });
  expect(JSON.stringify(await room.draft(academic))).not.toContain(purpose);
  expect((await choose(card, academic, purpose)).status).toBe(404);
});

it("发布预览只显示本次仍可见的专属内容，在另一场发布时不修改原活动的草稿", async () => {
  const initial = await step(academic, {
    draft_version: (await step(academic)).draft_version,
    material_ids: [],
    interest: "画地图",
  });
  await room.read("facts/confirm?event_id=" + academic, "POST", { facts: [initial.interest!.id] });
  const card = await room.ask(academic, purpose);
  expect((await choose(card, academic, purpose)).status).toBe(200);
  const publish = (event: string) =>
    room.read("publish?event_id=" + event, "POST", { public_page: false });
  const preview = (event: string) =>
    room.read("preview?view=event&version=published&event_id=" + event);
  await publish(academic);
  expect(JSON.stringify(await preview(academic))).toContain(purpose);
  expect(JSON.stringify(await preview(casual))).not.toContain(purpose);
  const entry = room.entries.get(academic)!;
  room.entries.set(academic, { ...entry, admission_id: randomUUID() });
  expect(JSON.stringify(await preview(academic))).not.toContain(purpose);
  room.entries.set(academic, entry);
  await publish(casual);
  expect(JSON.stringify(await room.service.published(room.user))).not.toContain(purpose);
  expect((await room.draft(academic)).profile.facts.map((f) => f.text)).toContain(purpose);
});

it("活动结束或原绑定失效后只做通用访谈，不带旧详情，也不跳到默认的另一场", async () => {
  await room.service.bindEvent(room.user, casual);
  const card = await room.ask(casual, purpose);
  expect((await choose(card, casual, purpose)).status).toBe(200);
  room.entries.get(casual)!.ended = true;
  room.eventContext.mockClear();
  expect(await selection(casual)).toMatchObject({ event: { ended: true } });
  expect(await context(casual)).toMatchObject({ event: null, lens_kind: "pro", draft: [] });
  expect(await room.draft(casual)).toMatchObject({ event: null, lens: "pro", cards: [] });
  expect(await room.read("draft")).toMatchObject({ event: null, lens: "pro", cards: [] });
  room.entries.delete(casual);
  expect(await room.read("draft")).toMatchObject({ event: null, lens: "pro", cards: [] });
  expect(room.defaultEvent).not.toHaveBeenCalled();
  expect(room.eventContext).not.toHaveBeenCalled();
  room.contexts.get(academic)!.ends_at = now;
  expect(await room.draft(academic)).toMatchObject({ event: null, lens: "pro" });
});

it("场次不一致、依赖暂时不可用时不误用默认活动，不写入错误草稿", async () => {
  const before = await step(academic);
  room.eventContext.mockResolvedValueOnce(room.contexts.get(casual)!);
  expect((await room.send("draft?event_id=" + academic)).status).toBe(404);
  room.signups.standing.mockRejectedValueOnce(new Error("暂时不可用"));
  expect(
    (
      await room.send("first-step?event_id=" + academic, "PUT", {
        draft_version: before.draft_version,
        material_ids: [],
        interest: "不应写入",
      })
    ).status,
  ).toBe(503);
  expect(await step(academic)).toEqual(before);
  room.eventContext.mockRejectedValueOnce(new Error("暂时不可用"));
  expect((await room.send("draft?event_id=" + academic)).status).toBe(503);
});

function interview(patch: Partial<ToolConversation> = {}): ToolOwner {
  return {
    userId: room.user,
    conversationId: randomUUID(),
    turn: 7,
    conversation: {
      module: "profile",
      eventId: academic,
      admissionId: room.entries.get(academic)!.admission_id,
      userTexts: [],
      userTextCount: 0,
      latestUserAt: null,
      ...patch,
    },
  };
}

const invoke = (
  owner: ToolOwner,
  name: string,
  input: unknown = {},
  emitUi = async () => randomUUID(),
) => room.tools.find((tool) => tool.definition.name === name)!.run(owner, input, { emitUi });

it("未指定场次才沿用本人绑定，没有绑定才读取默认活动", async () => {
  const owner = interview({ eventId: null, admissionId: null });
  const read = () => invoke(owner, "profile_get_context");
  expect(await read()).toMatchObject({ event: { id: academic } });
  await room.service.bindEvent(room.user, casual);
  expect(await read()).toMatchObject({ event: { id: casual } });
  expect(room.defaultEvent).toHaveBeenCalledTimes(1);
});

it("未委派访谈时八个工具都先拒绝，模型参数不能补交访谈，也不对外提供核验字段", async () => {
  const { conversation, ...owner } = interview();
  const emitUi = vi.fn(async () => randomUUID());
  expect(room.tools).toHaveLength(8);
  for (const tool of room.tools) {
    expect(JSON.stringify(tool.definition.inputSchema)).not.toMatch(
      /admissionId|userTexts|userTextCount|latestUserAt/,
    );
    await expect(tool.run(owner, { conversation }, { emitUi })).rejects.toMatchObject({
      code: "forbidden",
    });
  }
  expect(emitUi).not.toHaveBeenCalled();
  expect(room.signups.standing).not.toHaveBeenCalled();
  expect(room.defaultEvent).not.toHaveBeenCalled();
});

it("对话身份、场次和原凭据必须一致，换人、退场重入或核验失败均不能回落到另一场", async () => {
  const owner = interview();
  const read = (who: ToolOwner) => invoke(who, "profile_get_context", { event_id: casual });
  for (const invalid of [
    { ...owner, conversationId: "bad" },
    { ...owner, eventId: casual },
    { ...owner, userId: randomUUID() },
    interview({ module: "event" }),
    interview({ admissionId: null }),
    interview({ eventId: null }),
    interview({ admissionId: "bad" }),
    interview({ userTexts: ["对"] }),
    interview({ userTextCount: 1 }),
  ])
    await expect(read(invalid)).rejects.toMatchObject({ code: "forbidden" });
  room.signups.standing.mockRejectedValueOnce(new Error("暂时不可用"));
  await expect(read(owner)).rejects.toMatchObject({ code: "unavailable" });
  expect(room.eventContext).not.toHaveBeenCalled();
  expect(await read(owner)).toMatchObject({ event: { id: academic } });
  room.entries.set(academic, { id: academic, ended: false, admission_id: randomUUID() });
  await expect(read(owner)).rejects.toMatchObject({ code: "forbidden" });
  room.entries.get(academic)!.ended = true;
  await expect(read(owner)).rejects.toMatchObject({ code: "forbidden" });
  expect(await read(interview())).toMatchObject({ event: null, lens_kind: "pro" });
  expect(room.defaultEvent).not.toHaveBeenCalled();
});

it("提案只凭随委派来的原话核验，模型夹带的原话不能作证，其他消息不回传", async () => {
  const actual = "我走过四条步行路线";
  const invented = "我组织过三场步行活动";
  const other = "只想聊聊途中的花草";
  const owner = interview({ userTexts: [other, actual], userTextCount: 2, latestUserAt: now });
  const ops = [actual, invented].map((text) => ({
    op: "add",
    block: "experience",
    text,
    quote: text,
    origin: "said",
    value: { title: text },
  }));
  const emitUi = vi.fn(async () => randomUUID());
  const input = { ops, conversation: { ...owner.conversation, userTexts: [invented] } };
  for (const tool of room.tools.filter((tool) => tool.definition.name !== "profile_propose"))
    await expect(tool.run(owner, input, { emitUi })).rejects.toMatchObject({ code: "forbidden" });
  const partial = interview({ userTexts: [actual], userTextCount: 2, latestUserAt: now });
  await expect(invoke(partial, "profile_propose", input, emitUi)).rejects.toMatchObject({
    code: "forbidden",
  });
  expect(emitUi).not.toHaveBeenCalled();
  expect(room.signups.standing).not.toHaveBeenCalled();
  const result = (await invoke(owner, "profile_propose", input, emitUi)) as ProposeResult;
  expect(result.rejected).toEqual([]);
  expect(result.applied).toHaveLength(2);
  expect(result.applied[0]?.needs_confirm).toBeUndefined();
  expect(result.applied[1]?.needs_confirm).toBe(true);
  const outputs = [result, emitUi.mock.calls, await room.draft(academic)];
  expect(JSON.stringify(outputs)).not.toContain(other);
  expect(JSON.stringify(outputs)).not.toContain(owner.conversation!.admissionId);
});

it("发卡仅收本人发言总数，确认需要全部原话和发卡后的时间，不能借用别轮或另一对话", async () => {
  const saved = await step(academic, {
    draft_version: 0,
    material_ids: [],
    offer: { text: "我能帮忙画路线图" },
  });
  const fact = saved.offer!.id;
  const owner = interview({ userTextCount: 1 });
  const emitUi = vi.fn(async () => randomUUID());
  const card = await invoke(owner, "ui_confirm_facts", { facts: [fact] }, emitUi);
  expect(card).toMatchObject({ delivered: true });
  expect(JSON.stringify([card, emitUi.mock.calls])).not.toContain(owner.conversationId);
  const reply = async (patch: Partial<ToolConversation>, conversationId = owner.conversationId) => {
    const conversation = {
      ...owner.conversation!,
      userTextCount: 2,
      userTexts: ["对", "请核对"],
      latestUserAt: "2037-06-01T08:00:01Z",
      ...patch,
    };
    const caller = { ...owner, conversationId, conversation, turn: 8 };
    return (await invoke(caller, "profile_propose", {
      ops: [{ op: "confirm", fact }],
    })) as ProposeResult;
  };
  for (const patch of [
    { latestUserAt: null },
    { latestUserAt: now },
    { userTextCount: 3, userTexts: ["对", "先聊别的", "请核对"] },
  ])
    expect((await reply(patch)).rejected[0]?.code).toBe("forbidden");
  expect((await reply({}, randomUUID())).rejected[0]?.code).toBe("forbidden");
  expect((await step(academic)).offer?.confirmed).toBe(false);
  expect((await reply({})).rejected).toEqual([]);
  expect((await step(academic)).offer?.confirmed).toBe(true);
});
