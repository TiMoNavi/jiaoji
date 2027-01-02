import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createFact, sample } from "./visibility-fixture";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

async function profile() {
  const room = sample(db);
  const id = room.member();
  const fact = await createFact(room.service, id, "cover", "本人手绘地图");
  await room.service.userEdit(id, fact, { audience: "members", aiUse: ["build", "match_cite"] });
  return { ...room, id, fact, read: () => room.api.ownDraftExcerpt({ user_id: id }) };
}

it("取材仅含本人当前已发布的可用文字，撤下后不退回草稿或队友资料", async () => {
  const { read, id, fact, member, service, api, deleted } = await profile();
  const peer = member();
  await createFact(service, peer, "cover", "别人的作品");
  await service.publish(peer, true);
  expect(await read()).toBeNull();
  await service.publish(id, true);
  const initial = await read();
  expect(initial).toEqual({ revision: "1", text: "本人手绘地图" });
  await service.userEdit(id, fact, { text: "正在修改的草稿" });
  expect(await read()).toEqual(initial);
  await api.unpublish({ user_id: id });
  expect(await read()).toBeNull();
  deleted.add(id);
  await expect(read()).rejects.toMatchObject({ code: "forbidden" });
});

it("收紧可见性或取消撰写授权后立即停用；放宽不恢复旧版", async () => {
  const { read, id, fact, service } = await profile();
  await service.publish(id, true);
  expect(await read()).not.toBeNull();
  await service.userEdit(id, fact, { audience: "owner" });
  expect(await read()).toBeNull();
  await service.userEdit(id, fact, { audience: "public" });
  expect(await read()).toBeNull();
  await service.publish(id, true);
  expect(await read()).not.toBeNull();
  await service.userEdit(id, fact, { aiUse: ["match_cite"] });
  expect(await read()).toBeNull();
});
