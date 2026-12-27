import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { cache, interview, link, photo, resume, second } from "./interview-materials-fixture";

vi.mock("redis", () => ({ createClient: () => cache }));
let storage: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  storage = await createTestDb();
  db = storage.db as unknown as Db;
}, 60000);
afterAll(async () => storage?.pg.close());

it("没做第一步或主动跳过时不交付旧文件和网址，仍可选自己的照片", async () => {
  const { call, select, room } = await interview(db);
  const first = await call("list");
  expect(first.blocked).toBe(false);
  expect(first.text).toContain(photo.id);
  expect(first.text).not.toContain(resume.title);
  expect(first.text).not.toContain(link.url);
  await select();
  expect((await call("read", { id: resume.id })).blocked).toBe(true);
  expect((await call("fetch_link", { url: link.url, purpose: "preview" })).blocked).toBe(true);
  expect(room.calls).not.toContain("material.read");
  expect(room.calls).not.toContain("material.fetch_link");
  expect((await call("describe_photo", { id: photo.id })).text).toContain(photo.title);
});

it("仅本人勾选后能逐段读取和预览，补交链接、撤回及下一轮均刷新选择", async () => {
  const { call, select, room, turn } = await interview(db);
  await select(resume.id);
  expect((await call("list")).text).toContain(resume.id);
  const read = await call("read", { id: resume.id, range: { from: 0, to: 1 } });
  expect(read.text).toContain("合同路线原文");
  await turn(2);
  expect((await call("read", { id: second.id, user_id: randomUUID() })).blocked).toBe(true);
  expect((await call("fetch_link", { url: link.url, purpose: "read" })).blocked).toBe(true);
  expect(room.calls.filter((name) => name === "material.read")).toHaveLength(1);
  expect(room.calls).not.toContain("material.fetch_link");
  await select(link.id);
  expect((await call("list")).text).not.toContain(resume.id);
  expect((await call("fetch_link", { url: link.url, purpose: "read" })).text).toContain("路径原文");
  expect((await call("fetch_link", { url: link.url, purpose: "preview" })).text).toContain(
    "路径预览",
  );
  expect((await call("read", { id: resume.id })).blocked).toBe(true);
  await select();
  await turn(3);
  expect((await call("fetch_link", { url: link.url, purpose: "read" })).blocked).toBe(true);
});

it("本人单独确认头像不依赖文件和链接勾选，委派已进入下一轮时不能再展示旧卡或正文", async () => {
  const { call, select, room, turn } = await interview(db);
  const ask = () => call("request_avatar", { id: photo.id });
  await select();
  const card = await ask();
  expect(card.blocked).toBe(false);
  expect(card.text).toContain("尚未更换");
  room.after = async (name) => {
    if (name === "material.request_avatar") await turn(2);
    if (name === "material.read") await turn(3);
  };
  expect((await ask()).blocked).toBe(true);
  await select(resume.id);
  const late = await call("read", { id: resume.id });
  expect(late.blocked).toBe(true);
  expect(late.text).not.toContain("原文");
});

it("网址相同也不能交付另一份材料的正文或无法区分来源的预览", async () => {
  const { call, select, room } = await interview(db);
  await select(link.id);
  room.linkId = randomUUID();
  const result = await call("fetch_link", { url: link.url, purpose: "read" });
  expect(result.blocked).toBe(true);
  expect(result.text).not.toContain("路径原文");
  room.items = [...room.items, { ...link, id: room.linkId }];
  expect((await call("fetch_link", { url: link.url, purpose: "preview" })).blocked).toBe(true);
});

for (const method of ["list", "read", "fetch_link"])
  it(method + " 读取中取消勾选，已经生成的材料结果也不能交付", async () => {
    const { call, select, room } = await interview(db);
    await select(resume.id, link.id);
    room.after = async (name) => {
      if (name === "material." + method) await select();
    };
    const result = await call(method, { id: resume.id, url: link.url, purpose: "read" });
    if (method !== "list") expect(result.blocked).toBe(true);
    expect(result.text).not.toContain(resume.title);
    expect(result.text).not.toContain(link.url);
    expect(result.text).not.toContain("原文");
  });

it("旧委派和其他用途对话不能读取本人材料，图片也要复验对话归属", async () => {
  const { call, select, room, change } = await interview(db);
  await select(resume.id);
  await change({ module: "event" });
  expect((await call("list")).blocked).toBe(true);
  await change({ module: "profile", userId: randomUUID() });
  expect((await call("describe_photo", { id: photo.id })).blocked).toBe(true);
  await change({ userId: room.userId, deletedAt: new Date() });
  expect((await call("read", { id: resume.id })).blocked).toBe(true);
  expect(room.calls).toEqual([]);
});

it("读取中会话被删除或材料撤回，不能交付旧内容", async () => {
  const { call, select, change, room } = await interview(db);
  await select(resume.id);
  room.after = async (name) => {
    if (name === "material.read") await change({ deletedAt: new Date() });
  };
  expect((await call("read", { id: resume.id })).blocked).toBe(true);
  await change({ deletedAt: null });
  room.after = async (name) => {
    if (name === "material.read") room.items = room.items.filter((item) => item.id !== resume.id);
  };
  expect((await call("read", { id: resume.id })).blocked).toBe(true);
});

it("缺配置或暂时查不到选择，禁止回退到全量资料", async () => {
  for (const configured of [true, false]) {
    const { call, select, room } = await interview(db, configured);
    await select(resume.id);
    room.failed = true;
    expect((await call("read", { id: resume.id })).blocked).toBe(true);
    expect((await call("list")).text).not.toContain(resume.title);
    expect(room.calls).not.toContain("material.read");
  }
});
