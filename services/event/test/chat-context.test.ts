import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import {
  EventDraftView,
  eventPropose,
  type ToolConversation,
  type ToolOwner,
} from "@jiaoji/schema";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createEventChatApi } from "../src/public";
import { createEventTools } from "../src/tools";
import { admin, owner, peer, phaseServer } from "./fixtures/phase-app";
import { times } from "./fixtures/phase-samples";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
const clock = () => new Date(times.before);
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

async function scene() {
  const { service } = phaseServer(db, clock);
  const chat = createEventChatApi(service);
  const tools = createEventTools(service, clock);
  const { event_id } = await chat.createChatDraft({ user_id: owner });
  const conversation_id = randomUUID();
  const identity = { user_id: owner, event_id, conversation_id };
  const delegated = (overrides: Partial<ToolConversation> = {}): ToolOwner => ({
    userId: owner,
    conversationId: conversation_id,
    turn: 1,
    conversation: {
      module: "event",
      eventId: event_id,
      admissionId: null,
      latestUserAt: null,
      userTextCount: 0,
      userTexts: [],
      ...overrides,
    },
  });
  const read = (person = delegated()) =>
    tools.find((tool) => tool.auditName === "event.get_draft")!.run(person, {});
  const propose = (person: ToolOwner, ops: unknown[]) =>
    tools.find((tool) => tool.auditName === "event.propose")!.run(person, { ops });
  return { chat, service, identity, delegated, read, propose };
}

it("活动模块复核管理权，已关联的对话不能交给另一位管理员或转到另一场", async () => {
  const { chat, identity, read, delegated } = await scene();
  await expect(
    chat.chatAccess({ user_id: peer, event_id: identity.event_id }),
  ).rejects.toMatchObject({ code: "not_found" });
  await expect(chat.chat({ ...identity, user_id: peer })).rejects.toMatchObject({
    code: "not_found",
  });
  expect(EventDraftView.parse(await read()).event_id).toBe(identity.event_id);
  await expect(read({ ...delegated(), userId: admin })).rejects.toMatchObject({
    code: "not_found",
  });
  await expect(chat.chat({ ...identity, user_id: admin })).rejects.toMatchObject({
    code: "not_found",
  });
  const other = await chat.createChatDraft({ user_id: owner });
  await expect(read(delegated({ eventId: other.event_id }))).rejects.toMatchObject({
    code: "not_found",
  });
  await expect(chat.chat({ ...identity, ...other })).rejects.toMatchObject({ code: "not_found" });
  expect((await chat.chat(identity)).id).toBe(identity.event_id);
});

it("没有核验过的本场会话，或误带活动助手、画像、入场资料时拒绝", async () => {
  const { read, delegated, propose } = await scene();
  const person = delegated();
  for (const invalid of [
    { ...person, conversation: undefined },
    { ...person, eventId: randomUUID() },
    { ...person, conversationId: "not-a-conversation" },
    delegated({ module: "profile" }),
    delegated({ eventId: null }),
    delegated({ admissionId: randomUUID() }),
    delegated({ latestUserAt: times.before }),
    delegated({ userTextCount: 1, userTexts: [] }),
    delegated({ userTextCount: 1, userTexts: ["只读草稿不传原文"] }),
  ])
    await expect(read(invalid)).rejects.toMatchObject({ code: "forbidden" });
  const overLimit = delegated({ userTextCount: 101, userTexts: Array<string>(101).fill("周末") });
  await expect(
    propose(overLimit, [{ field: "title", origin: "ai", value: "折纸" }]),
  ).rejects.toMatchObject({ code: "forbidden" });
});

it("事实核对只采用本轮交过来的本人消息，不把工具参数当作原话", async () => {
  const { delegated, identity, propose, chat } = await scene();
  const quote = "在河岸一楼集合";
  const op = { field: "location", origin: "said", value: "河岸一楼", quote };
  const denied = eventPropose.output.parse(await propose(delegated(), [op]));
  expect(denied.applied).toEqual([]);
  expect(denied.rejected).toMatchObject([
    { field: "location", reason: expect.stringContaining("原话") },
  ]);
  const passed = eventPropose.output.parse(
    await propose(delegated({ userTextCount: 1, userTexts: [quote] }), [op]),
  );
  expect(passed.applied).toEqual(["location"]);
  expect((await chat.chat(identity)).info.location).toEqual("河岸一楼");
});

it("原话已遮蔽时按联系方式拒绝写入，同批其他字段仍分别核验", async () => {
  const { delegated, identity, propose, chat } = await scene();
  const quote = "咨询 bridge@example.invalid";
  const person = delegated({ userTextCount: 1, userTexts: ["咨询 [CONTACT_EMAIL_1]"] });
  const result = eventPropose.output.parse(
    await propose(person, [
      { field: "agenda", origin: "said", quote, value: [{ time: "09:30", title: quote }] },
      { field: "description", origin: "ai", value: "欢迎来信 [CONTACT_EMAIL_1]" },
      { field: "location", origin: "said", quote: "在河岸集合", value: "河岸" },
      { field: "title", origin: "ai", value: "纸桥工坊" },
    ]),
  );
  const reason = "联系方式不写进活动页面，请换个说法";
  expect(result.applied).toEqual(["title"]);
  expect(result.rejected).toEqual([
    { field: "agenda", reason },
    { field: "description", reason },
    { field: "location", reason: expect.stringContaining("找不到这句原话") },
  ]);
  expect(JSON.stringify(result)).not.toMatch(/bridge@example|CONTACT_EMAIL/);
  expect((await chat.chat(identity)).info).toMatchObject({
    title: "纸桥工坊",
    agenda: [],
    description: "",
    location: "",
  });
});

it("读取和修改草稿都只在工具副本里遮蔽历史联系方式，保留正文和时段", async () => {
  const { delegated, identity, propose, chat, read, service } = await scene();
  const audience = "纸艺社，微信 bridge_demo";
  const info = {
    description: "一起做纸桥，咨询 13800000000，限 35 人。",
    keywords: ["纸艺", "q@a.test"],
    starts_at: times.opens,
    ends_at: times.end,
    capacity: 35,
    highlights: [{ title: "展示", text: "寄给 bridge@example.invalid" }],
    agenda: [{ time: "09:30–10:15", title: "分组，微信 bridge_demo" }],
    notes: ["带 2 张纸", "电话 13800000000"],
  };
  await service.update(identity.user_id, identity.event_id, { ...info, audience });
  const initial = EventDraftView.parse(await read());
  const edit = eventPropose.output.parse(
    await propose(delegated(), [{ field: "title", origin: "ai", value: "纸桥工坊" }]),
  );
  expect(edit.applied).toEqual(["title"]);
  for (const draft of [initial, edit.draft]) {
    expect(draft.audience).toBe("纸艺社，[微信号]");
    expect(draft.info).toMatchObject({
      ...info,
      description: "一起做纸桥，咨询 [手机号]，限 35 人。",
      keywords: ["纸艺", "[邮箱]"],
      highlights: [{ title: "展示", text: "寄给 [邮箱]" }],
      agenda: [{ time: "09:30–10:15", title: "分组，[微信号]" }],
      notes: ["带 2 张纸", "电话 [手机号]"],
    });
  }
  expect(await chat.chat(identity)).toMatchObject({
    audience,
    info: { ...info, title: "纸桥工坊" },
  });
});

it("字段内的换行和制表不能让微信号进入活动或透过旧草稿返回工具", async () => {
  const { chat, identity, delegated, propose, service, read } = await scene();
  const contact = "微信\nbridge_demo";
  const result = eventPropose.output.parse(
    await propose(delegated(), [
      { field: "description", origin: "ai", value: contact },
      { field: "keywords", origin: "ai", value: ["微信\tbridge"] },
    ]),
  );
  expect(result.applied).toEqual([]);
  expect(result.rejected.map((item) => item.reason)).toEqual([
    "联系方式不写进活动页面，请换个说法",
    "联系方式不写进活动页面，请换个说法",
  ]);
  expect((await chat.chat(identity)).info).toMatchObject({ description: "", keywords: [] });
  await service.update(identity.user_id, identity.event_id, { description: contact });
  expect(EventDraftView.parse(await read()).info.description).toBe("[微信号]");
  expect((await chat.chat(identity)).info.description).toBe(contact);
});

it("断行的手机号和邮箱不写进草稿，旧草稿只遮蔽断开的联系方式", async () => {
  const { identity, delegated, propose, service, read, chat } = await scene();
  const description =
    "一楼看地图。\n二楼搭桥。\n电话 138\n0000\t0000，邮箱 bridge@\nexample.invalid。";
  const result = eventPropose.output.parse(
    await propose(delegated(), [
      { field: "description", origin: "ai", value: "先看图。\n电话 138\n0000\t0000" },
      { field: "subtitle", origin: "ai", value: "邮箱 bridge@\nexample.invalid" },
      { field: "title", origin: "ai", value: "看地图\n搭纸桥" },
    ]),
  );
  expect(result.applied).toEqual(["title"]);
  expect(result.rejected.map((item) => item.field)).toEqual(["description", "subtitle"]);
  expect(result.draft.info.title).toBe("看地图\n搭纸桥");
  await service.update(identity.user_id, identity.event_id, { description });
  expect(EventDraftView.parse(await read()).info.description).toBe(
    "一楼看地图。\n二楼搭桥。\n电话 [手机号]，邮箱 [邮箱]。",
  );
  expect((await chat.chat(identity)).info.description).toBe(description);
});

it("确认草稿时即使另一账号也有管理权，仍须原账号创建和修改；旧请求照常", async () => {
  const { call, service } = phaseServer(db, clock);
  const input = { title: "纸桥交流", expected_user_id: owner.toUpperCase() };
  expect((await call(admin, "POST", "", input)).status).toBe(409);
  const created = await call(owner, "POST", "", input);
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  expect((await call(admin, "PATCH", id, { ...input, title: "不能覆盖" })).status).toBe(409);
  expect((await service.get(owner, id)).info.title).toBe("纸桥交流");
  expect((await call(owner, "PATCH", id, { ...input, title: "新的标题" })).status).toBe(200);
  expect((await call(owner, "PATCH", id, { title: "普通手填" })).status).toBe(200);
  expect((await service.get(owner, id)).info.title).toBe("普通手填");
});

it("待确认的类别只能由原会话本人确认，同一决定不重复执行", async () => {
  const { identity, delegated, propose, chat } = await scene();
  await propose(delegated(), [{ field: "kind", origin: "ai", value: "academic" }]);
  const { pending } = await chat.chat(identity);
  const decision = { id: pending!.id, apply: true };
  await expect(chat.chat({ ...identity, decision, user_id: admin })).rejects.toMatchObject({
    code: "not_found",
  });
  await expect(
    chat.chat({ ...identity, decision, conversation_id: randomUUID() }),
  ).rejects.toMatchObject({ code: "conflict" });
  expect((await chat.chat({ ...identity, decision })).kind).toBe("academic");
  await expect(chat.chat({ ...identity, decision })).rejects.toMatchObject({ code: "conflict" });
});
