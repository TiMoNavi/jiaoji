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
    { headline: " " },
    { headline: "云".repeat(161) },
    { headline: "联系我 map@example.test" },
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

it("只填供给后可手写一句话，核对之前不发布，确认后按本人选择发布一次", async () => {
  const room = firstRoom(db);
  const { id, service } = room;
  const headline = "我是帮社区绘制步行地图的志愿者。";
  const saved = await room.save({ display_name: "叶知秋", material_ids: [], offer });
  await service.confirm(id, [saved.offer!.id]);
  expect((await room.publish(id, {})).status).toBe(422);
  const added = await room.save({ headline: " " + headline + " " });
  const view = await service.view(id);
  const intro = view.pending.find((entry) => entry.block === "cover")!;
  expect(intro).toMatchObject({ text: headline });
  expect(added.evidence.find((entry) => entry.id === intro.id)).toMatchObject({
    origin: "user",
    source: { kind: "user_edit" },
    confirmed: false,
  });
  expect(added.interest).toBeNull();
  expect((await room.publish(id, {})).status).toBe(422);
  await service.confirm(id, [intro.id]);
  const version = (await room.read()).draft_version;
  const request = randomUUID();
  const publish = () => service.publish(id, false, request, version);
  expect(await publish()).toMatchObject({ pub_no: 1, public_profile: null });
  expect((await publish()).pub_no).toBe(1);
  expect((await service.published(id))?.facts).toContainEqual(
    expect.objectContaining({ id: intro.id, text: headline, data: { headline } }),
  );
});

it("已有封面从核对入口修改，快填不可代改，也不重置本人选择的公开范围", async () => {
  const room = firstRoom(db);
  const { id, service } = room;
  const intro = await createFact(service, id);
  await room.save({ material_ids: [], offer });
  expect((await room.edit(id, intro, { audience: "event" })).status).toBe(200);
  const { draft_version } = await room.read();
  const clash = await room.request({ draft_version, headline: "改成别的话", offer: null });
  expect(clash.status).toBe(409);
  const latest = await room.save({ interest });
  expect(latest.offer?.text).toBe(offer.text);
  const covers = (await service.view(id)).profile.facts.filter((fact) => fact.block === "cover");
  expect(covers).toMatchObject([{ id: intro, audience: "event" }]);
  expect((await service.publish(id, true)).public_profile?.facts).toEqual([]);
});

it("快填时一起存下介绍和兴趣，去掉后可重写，再确认和发布才更新公开版", async () => {
  const room = firstRoom(db);
  const { id, service } = room;
  const saved = await room.save({ material_ids: [], interest, headline: "我记录雨天路线。" });
  const view = await service.view(id);
  const intro = view.pending.find((entry) => entry.block === "cover")!;
  expect(view.pending).toHaveLength(2);
  expect((await room.read()).evidence).toEqual(saved.evidence);
  await service.reject(id, [intro.id]);
  await service.confirm(id, [saved.interest!.id]);
  const first = await service.publish(id, true);
  expect(first.public_profile?.facts.map((fact) => fact.text)).toEqual([interest]);
  await service.bindEvent(id, otherRoom);
  const stale = await room.request({ draft_version: saved.draft_version, headline: "旧草稿" });
  expect(stale.status).toBe(409);
  const headline = "我给社区绘制步行地图。";
  await room.save({ headline });
  const [draft] = (await service.view(id)).pending;
  expect(draft?.id).not.toBe(intro.id);
  expect(draft?.text).toBe(headline);
  await service.confirm(id, [draft!.id]);
  expect((await service.published(id))?.facts.map((fact) => fact.text)).toEqual([interest]);
  const next = await service.publish(id, true);
  expect(next.public_profile?.facts.map((fact) => fact.text)).toContain(headline);
});

it("填写页抢先读取时，随后打开预览不应使无内容的第一份草稿过期", async () => {
  const room = firstRoom(db);
  const first = await room.read();
  const preview = await room.service.view(room.id);
  expect(preview.draft_version).toBe(first.draft_version);
  expect(await room.home()).toEqual({ state: "empty" });
  const input = { draft_version: first.draft_version, material_ids: [], interest };
  const saved = await room.read(input);
  expect(saved.interest?.text).toBe(interest);
  expect(saved.draft_version).toBeGreaterThan(first.draft_version);
  expect((await room.request({ ...input, interest: "另一个窗口的旧内容" })).status).toBe(409);
  expect((await room.read()).interest?.text).toBe(interest);
});

it("首次并排打开资料和预览，只建一份空版式，不生成已填信息", async () => {
  const room = firstRoom(db);
  const [step, preview] = await Promise.all([room.read(), room.service.view(room.id)]);
  const again = await room.read();
  expect([step.draft_version, preview.draft_version, again.draft_version]).toEqual([1, 1, 1]);
  expect(again.evidence).toEqual([]);
  expect(again.state).toBe("empty");
  expect(again.material_ids).toBeNull();
});
