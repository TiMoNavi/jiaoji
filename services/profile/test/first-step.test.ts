import { randomUUID } from "node:crypto";
import { beforeAll, afterAll, expect, it } from "vitest";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { ProposeInput } from "@jiaoji/schema";
import { firstRoom, resume, project } from "./first-step-fixture";
import { createFact, everyone, otherRoom } from "./visibility-fixture";

let storage: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  storage = await createTestDb();
  db = storage.db as unknown as Db;
}, 60000);
afterAll(async () => storage?.pg.close());
const offer = { text: "我能帮忙核对地图配色", category: "skill" };
const interest = "雨天在小巷走路";

it("先邀交资料，允许略过。只读不产生进度，显式储存能续写，不接受本场需要或越权字段", async () => {
  const room = firstRoom(db);
  const first = await room.read();
  expect(first.next).toBe("materials");
  expect(first.prompt).toMatch(/简历.*作品.*链接/);
  expect(first.material_ids).toBeNull();
  expect(first.materials.map((item) => item.id)).not.toContain(room.photo.id);
  expect(await room.home()).toEqual({ state: "empty" });
  const version = { draft_version: first.draft_version };
  expect((await room.request(undefined, null)).status).toBe(401);
  expect((await room.request({ ...version, offer })).status).toBe(422);
  for (const extra of [
    { need: "找队友" },
    { display_name: "a@map.test" },
    { offer: { ...offer, category: "unknown" } },
    { user_id: room.member() },
    { public_page: true },
    { interest: " " },
  ]) {
    expect((await room.request({ ...version, material_ids: [], ...extra })).status).toBe(422);
  }
  const saved = await room.save({ material_ids: [], display_name: "阿禾" });
  expect(saved.next).toBe("quick_fill");
  expect(saved.display_name).toBe("阿禾");
  expect(await room.home()).toEqual({ state: "draft" });
  expect(await room.read()).toEqual(saved);
  expect((await room.service.view(room.id)).profile.owner.displayName).toBe("阿禾");
  expect(room.person(room.id).displayName).toBe("顾岚");
  expect((await room.request({ ...version, material_ids: [], offer })).status).toBe(409);
  expect((await room.read()).offer).toBeNull();
});

it("只有兴趣也能完成第一步，待确认内容不能发布，已发布跨场续写需重新发布才改变名字和内容", async () => {
  const room = firstRoom(db);
  const id = room.id;
  const saved = await room.save({ material_ids: [], display_name: "林禾", interest });
  expect(saved).toMatchObject({
    state: "draft",
    next: "interview",
    offer: null,
    interest: { text: interest, confirmed: false },
  });
  expect((await room.publish(id, { public_page: true })).status).toBe(422);
  expect(await room.service.published(id)).toBeNull();
  await room.service.confirm(id, [saved.interest!.id]);
  expect((await room.read()).interest?.confirmed).toBe(true);
  const original = await room.service.publish(id, true);
  expect(original.public_profile?.owner.displayName).toBe("林禾");
  await room.service.bindEvent(id, otherRoom);
  const next = await room.save({ display_name: "小禾", interest: "沿河散步" });
  expect(next.state).toBe("published");
  expect(next.interest?.id).toBe(saved.interest?.id);
  expect(next.interest?.confirmed).toBe(false);
  const prior = await room.service.published(id);
  expect(prior?.owner.displayName).toBe("林禾");
  expect(prior?.facts.map((f) => f.text)).toEqual([interest]);
  await room.service.confirm(id, [next.interest!.id]);
  const latest = await room.service.publish(id, true);
  expect(latest.public_profile?.owner.displayName).toBe("小禾");
  expect(latest.public_profile?.facts.map((f) => f.text)).toEqual(["沿河散步"]);
  expect(room.person(id).displayName).toBe("顾岚");
});

it("供给仅作待确认草稿，模型不能覆盖。确认并发布后排序和引用可读同一分类", async () => {
  const room = firstRoom(db);
  const { id } = room;
  const viewer_id = room.member();
  await createFact(room.service, viewer_id);
  await room.service.publish(viewer_id);
  const evidence = () => room.api.matchEvidence({ event_id: everyone, viewer_id, ids: [id] });
  const saved = await room.save({ material_ids: [resume.id], offer });
  expect(saved.offer).toMatchObject({ ...offer, confirmed: false });
  expect((await evidence()).people).toEqual([]);
  const unchanged = await room.save({ offer });
  expect(unchanged.draft_version).toBe(saved.draft_version);
  const fact = saved.offer!.id;
  const operation = ProposeInput.parse({
    ops: [{ op: "set", fact, value: { title: "并未承诺的供给" } }],
  });
  const result = await room.service.propose(id, operation, { actor: "ai" });
  expect(result.rejected[0]?.code).toBe("user_locked");
  await createFact(room.service, id);
  await room.service.publish(id);
  expect(JSON.stringify(await evidence())).not.toContain(offer.text);
  await room.service.confirm(id, [fact]);
  expect(JSON.stringify(await evidence())).not.toContain(offer.text);
  await room.service.publish(id);
  const [candidate] = (await evidence()).people;
  for (const items of [candidate?.rank, candidate?.cite])
    expect(items?.find((item) => item.id === fact)).toMatchObject(offer);
  await room.save({ offer: null });
  expect((await room.read()).offer).toBeNull();
  expect(JSON.stringify(await evidence())).not.toContain(offer.text);
});

it("未处理、照片、非本人、重复或不存在的材料均不会写入草稿。材料服务失败时保留本人输入并能继续", async () => {
  const room = firstRoom(db);
  const saved = await room.save({ material_ids: [resume.id], display_name: "林禾", offer });
  const version = { draft_version: saved.draft_version };
  for (const material_ids of [
    [room.preparing.id],
    [room.photo.id],
    [room.other.id],
    [randomUUID()],
    [resume.id, resume.id],
  ]) {
    const bad = await room.request({ ...version, material_ids, display_name: "临时名字" });
    expect(bad.status).toBe(422);
  }
  expect(await room.read()).toEqual(saved);
  room.source.unavailable = true;
  expect((await room.request({ ...version, material_ids: [project.id] })).status).toBe(503);
  const interrupted = await room.read();
  expect(interrupted).toMatchObject({
    materials_unavailable: true,
    offer: saved.offer,
    display_name: "林禾",
  });
  const manual = await room.save({ interest });
  expect(manual.interest?.text).toBe(interest);
  room.source.unavailable = false;
  const recovered = await room.save({ material_ids: [project.id] });
  expect(recovered.material_ids).toEqual([project.id]);
  expect(recovered.interest?.text).toBe(interest);
  expect(recovered.offer).toEqual(saved.offer);
});

it("同一版的两个不同修改仅一个生效，重复相同输入不生成多条事实。草稿之间互不影响", async () => {
  const room = firstRoom(db);
  const first = await room.read();
  const write = (interest: string) =>
    room.request({ draft_version: first.draft_version, material_ids: [], interest });
  const responses = await Promise.all([write(interest), write("边走边写")]);
  expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
  const saved = await room.read();
  await room.save({ interest: saved.interest!.text });
  const view = await room.service.view(room.id);
  expect(view.profile.facts).toHaveLength(1);
  const other = room.member();
  expect((await room.request(undefined, other)).status).toBe(200);
  expect((await room.service.view(other)).profile.facts).toHaveLength(0);
  expect(await room.api.home({ user_id: other })).toEqual({ state: "empty" });
});
