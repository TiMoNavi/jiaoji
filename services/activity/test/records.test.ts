import { randomUUID } from "node:crypto";
import { png } from "./records-fixture";
import { commitScope } from "../src/records/scope";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import {
  ActivityHomeModule,
  ActivitySummaryOutput,
  blockDefinition,
  type RecordConfig,
  type RecordData,
  type RecordKind,
} from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, it, expect, vi } from "vitest";
import { activities, activityActions } from "../src/db";
import { eraseActivityData } from "../src/service";
import { assistantData } from "../src/assistant-data";
import { validateImage } from "../src/records/image";
import { answersFor } from "../src/records/actions";
import { MODULES } from "../src/registry";
import { createActivityCards } from "../src/cards";
import {
  conference,
  guest,
  owner,
  peer,
  admin,
  outsider,
  endsAt,
  opensAt,
} from "./fixtures/conference";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());

async function opened(kind: RecordKind, config: RecordConfig) {
  const room = conference(db);
  const draft = await room.service.create(owner, room.id, { kind, open: true, config });
  expect(draft.open).toBe(false);
  const card = await room.service.update(owner, room.id, draft.id, { version: 0, open: true });
  const proof = (by: string) => ({
    version: card.version,
    expected_user_id: by,
    commit_scope: commitScope(card.id, by, room.admissions.get(by)!),
  });
  const submit = (by: string, values: unknown, request?: string) =>
    room.act(by, card.id, "submit", { ...proof(by), values }, request);
  const remove = (by: string, id: string, request?: string) =>
    room.act(by, card.id, "withdraw", { ...proof(by), id }, request);
  const data = async (by: string) => (await room.view(by, card.id)) as RecordData;
  const report = async () => (await room.service.report(owner, room.id)).tables[0];
  const summary = async () => {
    const { items } = await room.service.list(owner, room.id, "assistant");
    const fields = assistantData(items, "activity." + kind, new Date(room.time.millis));
    return ActivitySummaryOutput.parse({ items: fields.get("items") ?? [] });
  };
  return { ...room, card, proof, submit, remove, data, report, summary };
}

const questions: RecordConfig["questions"] = [
  { id: "reply", label: "想体验什么？", type: "short", required: true },
  { id: "colors", label: "喜欢的配色", type: "multiple", choices: ["蓝", "绿", "红"] },
];

it("问卷只有本人可见，管理者、其他人、助手、动作回执和报表都不带私密答卷", async () => {
  const room = await opened("survey", { questions });
  const values = { reply: "安静折一座纸桥", colors: ["绿", "蓝"] };
  await room.submit(guest, values);
  const mine = await room.data(guest);
  expect(mine.mine[0]?.values).toEqual({ ...values, colors: ["蓝", "绿"] });
  expect(mine.can_submit).toBe(false);
  expect(mine.sealed).toBeUndefined();
  const report = await room.report();
  expect(report?.rows).toEqual([
    ["想体验什么？", "1"],
    ["喜欢的配色", "1"],
  ]);
  const actions = await db
    .select({ input: activityActions.input })
    .from(activityActions)
    .where(eq(activityActions.activityId, room.card.id));
  const summary = await room.summary();
  expect(summary.items[0]?.detail).toBe("共 1 份");
  const seen = JSON.stringify([
    await room.data(owner),
    await room.data(peer),
    await room.data(admin),
    summary,
    report,
    actions,
  ]);
  for (const secret of [values.reply, guest, room.admissions.get(guest)!, mine.mine[0]!.id])
    expect(seen).not.toContain(secret);
  await expect(room.service.report(guest, room.id)).rejects.toMatchObject({ code: "forbidden" });
  await expect(room.data(outsider)).rejects.toMatchObject({ code: "not_found" });
});

it("提交后仍禁止改题，撤回全部也不能重解释旧记录，时间与图标仍可调整", async () => {
  const { submit, remove, data, card, service, id } = await opened("survey", { questions });
  await submit(guest, { reply: "画地图" });
  await remove(guest, (await data(guest)).mine[0]!.id);
  expect(await data(owner)).toMatchObject({ count: 0, sealed: true });
  const change = (config: RecordConfig) =>
    service.update(owner, id, card.id, { version: 1, config });
  await expect(
    change({ questions: [{ ...questions[0]!, label: "参加哪一队？" }] }),
  ).rejects.toMatchObject({ code: "conflict" });
  const icon = "M2 2L8 8";
  await change({ questions, icon, closes_at: new Date(endsAt).toISOString() });
  await expect(submit(guest, { reply: "旧页面" })).rejects.toMatchObject({ code: "conflict" });
});

it("选项、题目和答案均校验，越权字段和联系方式不落库", async () => {
  const { submit, data } = await opened("survey", { questions });
  for (const values of [
    {},
    { reply: " " },
    { reply: "hello@example.invalid" },
    { reply: "a", admin: true },
    { reply: "b", colors: ["蓝", "蓝"] },
    { reply: "b", colors: ["黄"] },
    { reply: ["a"] },
  ])
    await expect(submit(guest, values)).rejects.toMatchObject({ code: "validation_failed" });
  expect((await data(guest)).mine).toHaveLength(0);
  expect(() =>
    answersFor([{ id: "detail", type: "long", label: "内容" }], { unknown: "答" }),
  ).toThrow();
});

it("投票只返回汇总，提交和撤回都绑定原请求、入场与内容", async () => {
  const room = await opened("poll", { body: "想去哪里？", options: ["北岸", "南岸"] });
  const token = randomUUID();
  await room.submit(guest, { choice: "北岸" }, token);
  await room.submit(guest, { choice: "北岸" }, token);
  await room.submit(guest, { choice: "北岸" });
  await expect(room.submit(guest, { choice: "南岸" }, token)).rejects.toMatchObject({
    code: "conflict",
  });
  await expect(room.submit(guest, { choice: "东边" })).rejects.toMatchObject({
    code: "validation_failed",
  });
  const mine = await room.data(guest);
  expect(mine.mine[0]?.values).toEqual({});
  expect(mine.totals).toEqual({ 北岸: 1, 南岸: 0 });
  const other = await room.data(owner);
  expect(other.items).toBeUndefined();
  expect(other.mine).toEqual([]);
  expect((await room.report())?.rows).toEqual([
    ["北岸", "1"],
    ["南岸", "0"],
  ]);
  const key = mine.mine[0]!.id;
  await expect(room.remove(peer, key)).rejects.toMatchObject({ code: "not_found" });
  const withdrawn = randomUUID();
  await room.remove(guest, key, withdrawn);
  await room.remove(guest, key, withdrawn);
  expect((await room.data(guest)).count).toBe(0);
  room.admissions.set(guest, randomUUID());
  await expect(room.submit(guest, { choice: "北岸" }, token)).rejects.toMatchObject({
    code: "conflict",
  });
});

it("接龙最后一席只给一人，空出后可重新参加，重入不继承旧名额", async () => {
  const room = await opened("relay", { capacity: 1 });
  const results = await Promise.allSettled(
    [guest, peer].map((user) => room.submit(user, { note: "北门集合" })),
  );
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  const winner = results[0]!.status === "fulfilled" ? guest : peer;
  const left = winner === guest ? peer : guest;
  const key = (await room.data(winner)).mine[0]!.id;
  const waiting = await room.data(left);
  expect(waiting.can_submit).toBe(false);
  expect(JSON.stringify(waiting)).not.toContain(winner);
  expect((await room.report())?.rows).toEqual([["北门集合", ""]]);
  await room.remove(winner, key);
  await room.submit(left, { note: "东门集合" });
  const prev = (await room.data(left)).mine[0]!.id;
  room.admissions.set(left, randomUUID());
  expect((await room.data(left)).count).toBe(0);
  await expect(room.remove(left, prev)).rejects.toMatchObject({ code: "not_found" });
  await room.submit(winner, { note: "下午出发" });
  expect((await room.data(left)).items?.[0]?.values.note).toBe("下午出发");
});

it("接龙不会超卖或串实例，注销后正文、操作记录和汇总同步移除", async () => {
  const room = await opened("relay", { capacity: 2 });
  const other = await room.service.create(owner, room.id, { kind: "relay" });
  await room.submit(guest, { note: "带折纸材料" });
  await room.submit(peer, { note: "带纸笔" });
  expect((await room.summary()).items).toEqual([{ title: "接龙", detail: "共 2 份" }]);
  expect((await room.service.report(owner, room.id)).tables.map((t) => t.name)).toEqual([
    "接龙",
    "接龙 2",
  ]);
  await expect(
    room.service.update(owner, room.id, room.card.id, { version: 1, config: { capacity: 1 } }),
  ).rejects.toMatchObject({ code: "conflict" });
  await db.transaction((tx) => eraseActivityData(tx, guest));
  const rows = await db.select().from(activities).where(eq(activities.eventId, room.id));
  expect(JSON.stringify(rows)).not.toContain("带折纸材料");
  expect(JSON.stringify(rows)).not.toContain(guest);
  expect(rows.find((row) => row.id === other.id)?.state).toMatchObject({ rows: [] });
  const actions = await db
    .select()
    .from(activityActions)
    .where(eq(activityActions.activityId, room.card.id));
  expect(actions.some((item) => item.actorId === guest)).toBe(false);
  expect((await room.data(peer)).count).toBe(1);
  expect((await room.report())?.rows).toEqual([["带纸笔", ""]]);
});

it("关板、未到时间和截止后禁止提交或重放，确认立即开放才请求通知", async () => {
  const opens_at = new Date(opensAt + 1000).toISOString();
  const room = await opened("relay", { notify: true, opens_at, body: "只在开放时可读" });
  expect(await room.notices()).toHaveLength(0);
  expect(await room.data(guest)).toEqual({ mine: [] });
  await expect(room.submit(guest, { note: "早到" })).rejects.toMatchObject({ code: "conflict" });
  room.time.millis += 1000;
  const key = randomUUID();
  await room.submit(guest, { note: "按时" }, key);
  room.time.millis = endsAt;
  await expect(room.submit(guest, { note: "按时" }, key)).rejects.toMatchObject({
    code: "conflict",
  });
  const current = await opened("relay", { notify: true });
  expect(await current.notices()).toMatchObject([
    { kind: "activity_update", target_id: current.card.id, version: 1 },
  ]);
  await current.service.update(owner, current.id, current.card.id, { version: 1, open: false });
  await expect(current.submit(owner, { note: "已关闭" })).rejects.toMatchObject({
    code: "conflict",
  });
  expect(await current.data(guest)).toEqual({ mine: [] });
});

it("首页使用实例图标与个人进度，摘要不带内容和编号", async () => {
  const icon = "M3 4h7v8z";
  const room = await opened("relay", { icon });
  const cards = createActivityCards(
    db,
    room.signups,
    { gates: async () => room.gates },
    () => new Date(room.time.millis),
  );
  const home = async () =>
    ActivityHomeModule.parse((await cards.home({ event_id: room.id, user_id: guest })).modules[0]);
  expect(await home()).toMatchObject({ status: "available", icon, actions: ["view", "submit"] });
  await room.submit(guest, { note: "秘密地点" });
  expect(await home()).toMatchObject({ status: "completed", actions: ["view"] });
  expect(JSON.stringify(await home())).not.toContain("秘密地点");
});

it("图文拒绝外链、SVG、伪装、尺寸越界、损坏或过大的图片", () => {
  expect(() => validateImage(png())).not.toThrow();
  for (const input of [
    "https://paper.invalid/p.png",
    "stored",
    "data:image/svg+xml,<svg/>",
    png(1025),
    png(1, Buffer.alloc(9000)),
    png(1, Buffer.from([9, 0, 0, 0, 0])),
    png().slice(0, -8),
    "data:image/png;base64," + "A".repeat(131073),
  ])
    expect(() => validateImage(input)).toThrow();
});

it("图片只在本场按权限单独读取，列表不带原图，助手只看公开文字", async () => {
  const room = conference(db);
  const image = png(),
    body = "北门沿河向东走";
  const create = (image: string) =>
    room.service.create(owner, room.id, { kind: "article", config: { image, body } });
  await expect(create("stored")).rejects.toMatchObject({ code: "validation_failed" });
  const card = await create(image);
  const read = (user: string, query = "image", version = 0) =>
    room.service.query(user, room.id, card.id, query, version);
  expect(card.config).toMatchObject({ image: "stored" });
  expect(await read(owner, "preview")).toEqual({ image });
  await expect(read(guest, "preview")).rejects.toMatchObject({ code: "forbidden" });
  await expect(read(guest)).rejects.toMatchObject({ code: "conflict" });
  expect(JSON.stringify(await room.service.list(guest, room.id))).not.toContain(body);
  await room.service.update(owner, room.id, card.id, {
    version: 0,
    open: true,
    config: card.config,
  });
  await expect(read(guest)).rejects.toThrow();
  expect(await read(guest, "image", 1)).toEqual({ image });
  const ordinary = await room.service.list(guest, room.id);
  expect(JSON.stringify(ordinary)).not.toContain(image);
  const assistant = (await room.service.list(owner, room.id, "assistant")).items;
  expect(assistantData(assistant, "activity.article", new Date(opensAt)).get("items")).toEqual([
    { title: "图文", detail: body },
  ]);
  expect(JSON.stringify(assistant)).not.toContain(image);
  expect(MODULES.article.copySettings?.(card.config, {})).not.toHaveProperty("image");
  room.members.delete(guest);
  await expect(read(guest, "image", 1)).rejects.toMatchObject({ code: "not_found" });
});

it.each(["article", "survey", "poll", "relay"] as const)("新说明 %s 的助手权限默认关闭", (kind) => {
  expect(blockDefinition(kind).ai.every((access) => access.defaultEnabled === false)).toBe(true);
});

it("两位主办方只换图也要比版本，旧预览和旧图片地址不能读到新图", async () => {
  const { card, service, id } = await opened("article", { image: png() });
  const edit = (user: string, image: string) =>
    service.update(user, id, card.id, { version: card.version, config: { image } });
  const image = png(1, Buffer.from([0, 23, 22, 21, 255]));
  const current = await edit(admin, image);
  expect(current.config).toEqual(card.config);
  await expect(edit(owner, png())).rejects.toMatchObject({ code: "conflict" });
  const read = (who: string, query: string, version?: number) =>
    service.query(who, id, card.id, query, version);
  await expect(read(guest, "image")).rejects.toThrow();
  await expect(read(guest, "image", card.version)).rejects.toThrow();
  await expect(read(owner, "preview", card.version)).rejects.toThrow();
  await expect(read(guest, "preview", current.version)).rejects.toMatchObject({
    code: "forbidden",
  });
  await expect(read(guest, "image", current.version)).resolves.toEqual({ image });
  await expect(read(owner, "preview", current.version)).resolves.toEqual({ image });
});

it("在核对名单时刚关闭图文，返回前不能继续交付旧图或错用其他实例的占位", async () => {
  const { card, service, id, signups } = await opened("article", { image: png() });
  const other = await service.create(owner, id, { kind: "article" });
  await expect(
    service.update(owner, id, other.id, { version: other.version, config: card.config }),
  ).rejects.toMatchObject({ code: "validation_failed" });
  const original = signups.roster;
  vi.spyOn(signups, "roster").mockImplementationOnce(async (input) => {
    await service.update(owner, id, card.id, { version: card.version, open: false });
    return original(input);
  });
  await expect(service.query(guest, id, card.id, "image", card.version)).rejects.toThrow();
});

it("另一标签切号、重入或改用同名实例后，旧草稿和回执均不能再次提交或撤回", async () => {
  const room = await opened("survey", { questions });
  const proof = room.proof(guest);
  const input = { ...proof, values: { reply: "私人安排" } };
  const send = (who: string, packet: unknown, request?: string) =>
    room.act(who, room.card.id, "submit", packet, request);
  const key = randomUUID();
  expect((await room.data(guest)).commit_scope).toBe(proof.commit_scope);
  await expect(send(peer, input)).rejects.toMatchObject({ code: "forbidden" });
  await expect(send(peer, { ...input, expected_user_id: peer })).rejects.toMatchObject({
    code: "forbidden",
  });
  await expect(send(guest, { ...input, expected_user_id: undefined })).rejects.toMatchObject({
    code: "validation_failed",
  });
  await expect(send(guest, { ...input, commit_scope: undefined })).rejects.toMatchObject({
    code: "validation_failed",
  });
  await send(guest, input, key);
  const id = (await room.data(guest)).mine[0]!.id;
  const undo = (user: string) => room.act(user, room.card.id, "withdraw", { ...proof, id });
  await expect(undo(peer)).rejects.toMatchObject({ code: "forbidden" });
  const other = await room.service.create(owner, room.id, {
    kind: "survey",
    config: { questions },
  });
  await room.service.update(owner, room.id, other.id, { version: 0, open: true });
  await expect(room.act(guest, other.id, "submit", input)).rejects.toMatchObject({
    code: "forbidden",
  });
  room.admissions.set(guest, randomUUID());
  await expect(undo(guest)).rejects.toMatchObject({ code: "forbidden" });
  await expect(send(guest, input, key)).rejects.toMatchObject({ code: "forbidden" });
  await expect(send(guest, input)).rejects.toMatchObject({ code: "forbidden" });
  expect((await room.data(guest)).mine).toEqual([]);
  expect((await room.data(peer)).mine).toEqual([]);
});
