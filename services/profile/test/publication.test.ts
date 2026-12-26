import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { ProposeInput } from "@jiaoji/schema";
import { publications } from "../src/db";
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
      ageBand: "unknown",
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
