import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { ProposeInput } from "@jiaoji/schema";
import { createPublicationReader } from "../src/public";
import { facts, publications } from "../src/db";
import { createProfileService, type ProfileService, type ServiceOptions } from "../src/service";

let storage: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let service: ProfileService;

async function unexpected(): Promise<never> {
  throw new Error("发布测试不应访问对话或材料");
}

function directory(): ServiceOptions["identity"] {
  return {
    card: async (id) => ({
      id,
      displayName: "顾岚",
      handle: "mapmaker",
      status: "active",

      avatarUpdatedAt: null,
    }),
    byHandle: unexpected,
    defaultMatchConsent: async () => {},
  };
}
beforeAll(async () => {
  storage = await createTestDb();
  db = storage.db as unknown as Db;
  service = createProfileService(db, {
    identity: directory(),
    materials: { texts: unexpected, digest: unexpected },
    conversations: {
      find: unexpected,
      create: unexpected,
      unbindEvent: unexpected,
      eventId: unexpected,
      bindEvent: unexpected,
      userTexts: unexpected,
      latestUserAt: unexpected,
    },
  });
}, 60_000);
afterAll(async () => storage?.pg.close());

const headline = "我画城市步行地图";
const cover = {
  op: "add",
  block: "cover",
  origin: "said",
  text: headline,
  quote: headline,
  value: { headline },
};
const context = { actor: "ai" as const, userTexts: async () => [headline] };

async function confirmedCover(userId: string) {
  const result = await service.propose(userId, ProposeInput.parse({ ops: [cover] }), context);
  expect(result.rejected).toEqual([]);
  const id = result.applied[0]?.fact_id;
  if (!id) throw new Error("未生成封面");
  return id;
}

async function publishVersion(userId: string, legacy: boolean) {
  await service.publish(userId);
  if (legacy) {
    // 旧版保存了事实与版式的修订号，没有整份快照。
    await db.update(publications).set({ pageData: null }).where(eq(publications.userId, userId));
  }
}

for (const legacy of [false, true]) {
  const label = legacy ? "历史修订" : "整页快照";
  it(label + "沿用发布时的内容，立即隐藏收紧或撤回的内容", async () => {
    const userId = randomUUID();
    const id = await confirmedCover(userId);
    await publishVersion(userId, legacy);
    await service.userEdit(userId, id, { data: { headline: "尚未发布的项目" }, audience: "owner" });
    const page = await service.published(userId);
    expect(page?.facts).toMatchObject([{ id, audience: "owner", data: { headline } }]);
    await service.reject(userId, [id]);
    const removed = await service.published(userId);
    expect(removed?.facts).toEqual([]);
    expect(removed?.layout.blocks.flatMap((item) => item.factIds)).not.toContain(id);
  });

  it(label + "只给读者和推荐使用已确认的版本，未确认的改写仍在草稿", async () => {
    const userId = randomUUID();
    const id = await confirmedCover(userId);
    await publishVersion(userId, legacy);
    await db
      .update(facts)
      .set({
        status: "draft",
        rev: 2,
        text: "尚未确认",
        data: { headline: "尚未确认" },
      })
      .where(eq(facts.id, id));
    const page = await service.published(userId);
    expect(page?.facts).toMatchObject([
      { status: "confirmed", text: headline, data: { headline } },
    ]);
    const reader = createPublicationReader(db);
    const released = (await reader.publishedFacts([userId])).get(userId);
    expect(released).toMatchObject([{ text: headline, policy: { status: "confirmed" } }]);
    expect(JSON.stringify([page, released])).not.toContain("尚未确认");
  });

  it(label + "中原来私密的内容，放宽后仍需本人重新发布", async () => {
    const userId = randomUUID();
    const id = await confirmedCover(userId);
    await service.userEdit(userId, id, { audience: "owner" });
    await publishVersion(userId, legacy);
    await service.userEdit(userId, id, { audience: "public" });
    expect((await service.published(userId))?.facts[0]?.audience).toBe("owner");
    await publishVersion(userId, legacy);
    expect((await service.published(userId))?.facts[0]?.audience).toBe("public");
  });
}

it("旧记录缺失发布修订时，不从最新草稿取内容送给访客或推荐", async () => {
  const userId = randomUUID();
  const id = await confirmedCover(userId);
  await publishVersion(userId, true);
  await service.userEdit(userId, id, { text: "还在修改的定位" });
  await db
    .update(publications)
    .set({ factRevs: { [id]: 800 } })
    .where(eq(publications.userId, userId));
  const reader = createPublicationReader(db);
  expect((await reader.publishedFacts([userId])).get(userId)).toEqual([]);
  expect((await service.published(userId))?.facts).toEqual([]);
});

it("关闭事实引用时，推荐立即收紧用途，原始证据仍由内部发布读取保留", async () => {
  const userId = randomUUID();
  const id = await confirmedCover(userId);
  const result = await service.publish(userId, true);
  expect(result.public_profile?.facts[0]?.source).toEqual({ kind: "withheld" });
  expect((await service.published(userId))?.facts[0]?.source.kind).toBe("interview");
  await db
    .update(facts)
    .set({ aiUse: ["match_rank"] })
    .where(eq(facts.id, id));
  const reader = createPublicationReader(db);
  const released = (await reader.publishedFacts([userId])).get(userId);
  expect(released?.[0]?.policy.aiUse).toEqual(["match_rank"]);
  expect((await service.published(userId))?.facts[0]?.aiUse).toEqual(["match_rank"]);
});

it("换版本不沿用场外授权，名单、访客版和同场版使用同一个发布号", async () => {
  const userId = randomUUID();
  await confirmedCover(userId);
  const reader = createPublicationReader(db);
  const access = () => reader.publicationList([userId]);
  expect(await access()).toEqual({ ids: [], public_ids: [] });
  await service.publish(userId, true);
  expect(await access()).toEqual({ ids: [userId], public_ids: [userId] });
  expect((await service.published(userId, true))?.meta.publishedNo).toBe(1);
  await service.publish(userId);
  expect(await access()).toEqual({ ids: [userId], public_ids: [] });
  expect(await service.published(userId, true)).toBeNull();
  expect((await service.published(userId))?.meta.publishedNo).toBe(2);
});

it("批量写入逐项报错，后续操作仍能引用本次成功写入的事实", async () => {
  const userId = randomUUID();
  const ops = [
    { ...cover, ref: "t_first" },
    { ...cover, ref: "t_second" },
    { op: "set", fact: "t_first", value: { headline: "给步行者画地图" } },
  ];
  const result = await service.propose(userId, ProposeInput.parse({ ops }), context);
  expect(result.rejected.map((r) => r.index)).toEqual([1]);
  expect(result.applied.map((r) => r.index)).toEqual([0, 2]);
  expect(result.applied[1]?.fact_id).toBe(result.applied[0]?.fact_id);
});
