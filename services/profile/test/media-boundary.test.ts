import { randomUUID } from "node:crypto";
import { beforeAll, afterAll, it, expect } from "vitest";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { eq } from "drizzle-orm";
import { facts } from "../src/db";
import { newFactId, ProposeInput } from "@jiaoji/schema";
import { sample, createFact } from "./visibility-fixture";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());

it("文字编辑、AI 提案、卡片和积木配置不能直接塞入外部照片或未校验的媒体", async () => {
  const room = sample(db);
  const id = room.member();
  const fact = await createFact(room.service, id, "interests", "周日搭纸桥");
  const view = await room.service.view(id);
  const node = view.profile.layout.blocks.find((b) => b.type === "contact")!;
  const image = { mediaId: randomUUID() };
  const src = "https://untrusted.example/picture.png";
  const payloads = [
    { op: "add", block: "gallery", text: "纸桥照片", origin: "inferred", value: { image } },
    { op: "set", fact, path: "/photo", value: { src } },
    { op: "set_block", block_id: node.id, props: { avatar: image } },
    { op: "set_block", block_id: node.id, props: { headline: "联系我 user@example.test" } },
    { op: "add_block", type: "text", title: "联系我 user@example.test" },
  ];
  const proposals = await room.service.propose(id, ProposeInput.parse({ ops: payloads }), {
    actor: "ai",
  });
  expect(proposals.rejected).toHaveLength(payloads.length);
  expect((await room.edit(id, fact, { data: { photo: image } })).status).toBe(422);
  expect((await room.edit(id, fact, { data: { photo: { src } } })).status).toBe(422);
  expect((await room.edit(id, fact, { data: { photo: null } })).status).toBe(422);
  expect(JSON.stringify((await room.service.view(id)).profile)).not.toMatch(/example|mediaId/);
});

it("旧资料中的本场需要不能再次写入主页，AI 主动收紧的用途能生效", async () => {
  const room = sample(db);
  const id = room.member();
  const ops = [
    {
      op: "add",
      block: "seeking",
      origin: "said",
      value: { title: "临时招募" },
      text: "临时招募",
      quote: "临时招募",
    },
    {
      op: "add",
      block: "cover",
      origin: "said",
      text: "制作步行地图",
      value: { headline: "制作步行地图" },
      quote: "制作步行地图",
      ai_use: ["build"],
    },
  ];
  const result = await room.service.propose(id, ProposeInput.parse({ ops }), {
    actor: "ai",
    userTexts: async () => ["制作步行地图", "临时招募"],
  });
  expect(result.rejected.map((item) => item.index)).toEqual([0]);
  const profile = (await room.service.view(id)).profile;
  expect(profile.facts).toMatchObject([{ aiUse: ["build"] }]);
  expect(JSON.stringify(profile)).not.toContain("临时招募");
});

async function addPortrait(userId: string, mediaId: string) {
  const id = newFactId();
  await db.insert(facts).values({
    userId,
    id,
    role: "none",
    blockType: "gallery",
    status: "confirmed",
    sourceKind: "photo",
    text: "头像",
    data: { image: { mediaId, src: "https://unsafe.example/user.png" } },
    aiUse: [],
    audience: "event",
  });
  return id;
}

it("照片服务没有连接不能发布未经核验的图，保留原有发布", async () => {
  const room = sample(db);
  const id = room.member();
  await createFact(room.service, id);
  await room.service.publish(id, true);
  await addPortrait(id, randomUUID());
  const response = await room.publish(id, { public_page: true });
  expect(response.status).toBe(503);
  expect(await response.text()).toContain("照片");
  expect((await room.service.published(id))?.meta.publishedNo).toBe(1);
});

it("发布后的账号头像不替换已发布主页，独立头像撤回后也不恢复账号图", async () => {
  const checks: unknown[] = [];
  const unused = async (): Promise<never> => {
    throw new Error("不应操作原图");
  };
  const room = sample(db, {
    checkPhotos: async (req) => {
      checks.push(req);
      return {};
    },
    savePhoto: unused,
    readPhoto: unused,
  });
  const id = room.member();
  const other = room.member();
  room.avatars.set(id, new Date(1));
  await createFact(room.service, id);
  const first = await room.service.publish(id, true);
  expect(first.public_profile?.owner.avatar?.src).toContain("?v=1");
  room.avatars.set(id, new Date(Date.now() + 10000));
  expect((await room.service.published(id))?.owner.avatar).toBeUndefined();
  room.avatars.set(id, new Date(1));
  const mediaId = randomUUID();
  const portrait = await addPortrait(id, mediaId);
  const second = await room.service.publish(id, true);
  expect(second.public_profile?.owner.avatar).toBeUndefined();
  expect(checks).toContainEqual({ user_id: id, items: [{ id: mediaId, purpose: "avatar" }] });
  const response = await room.page(other, id);
  expect(await response.json()).toMatchObject({
    profile: { owner: { avatar: { mediaId, src: expect.stringMatching(/^\/api\/profiles\//u) } } },
  });
  await db
    .update(facts)
    .set({ data: { image: { mediaId: randomUUID() } } })
    .where(eq(facts.id, portrait));
  expect((await room.service.published(id))?.owner.avatar).toBeUndefined();
  await db.update(facts).set({ status: "withdrawn" }).where(eq(facts.id, portrait));
  expect((await room.service.published(id))?.owner.avatar).toBeUndefined();
  expect(await room.api.publishedAt({ user_id: id })).toMatchObject({ custom_avatar: true });
});

it("取消用于访谈后，摘要、上下文、确认卡和模型操作不得再读写该事实", async () => {
  const room = sample(db);
  const id = room.member();
  const fact = await createFact(room.service, id);
  expect(JSON.stringify(await room.service.digest(id))).toContain("制作步行地图");
  await room.edit(id, fact, { aiUse: ["match_rank"] });
  expect(JSON.stringify(await room.service.context(id))).not.toContain("制作步行地图");
  expect(JSON.stringify(await room.service.digest(id))).not.toContain("制作步行地图");
  await expect(room.service.factsDigest(id, [fact])).rejects.toThrow("找不到");
  const input = ProposeInput.parse({ ops: [{ op: "remove", fact }] });
  const result = await room.service.propose(id, input, { actor: "ai" });
  expect(result.rejected).toMatchObject([{ code: "not_found" }]);
  expect((await room.service.view(id)).profile.facts[0]?.id).toBe(fact);
});

it("核验媒体期间收紧可见范围，本次读取不能带回已收紧的资料", async () => {
  const unused = async (): Promise<never> => {
    throw new Error("不应操作原图");
  };
  let duringVerification: (() => Promise<unknown>) | undefined;
  const room = sample(db, {
    savePhoto: unused,
    readPhoto: unused,
    checkPhotos: async () => {
      const current = duringVerification;
      duringVerification = undefined;
      await current?.();
      return {};
    },
  });
  const id = room.member();
  const friend = room.member();
  const fact = await createFact(room.service, id);
  await addPortrait(id, randomUUID());
  await room.service.publish(id, true);
  duringVerification = () => room.service.userEdit(id, fact, { audience: "owner" });
  const stale = await room.page(friend, id);
  expect(await stale.text()).not.toContain("制作步行地图");
  const fresh = await room.page(friend, id);
  expect(fresh.status).toBe(200);
  expect(await fresh.text()).not.toContain("制作步行地图");
});
