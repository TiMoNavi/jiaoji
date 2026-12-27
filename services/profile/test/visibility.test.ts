import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, afterAll, describe, it, expect } from "vitest";
import { eq } from "drizzle-orm";
import { outbox, type Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { ProfileData, ProposeInput, type ProfileFact } from "@jiaoji/schema";
import { publications } from "../src/db";
import {
  sample,
  createFact,
  coverText,
  everyone,
  otherRoom,
  interestText,
  pair,
} from "./visibility-fixture";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());

async function profile(response: Response) {
  expect(response.status).toBe(200);
  const body = (await response.json()) as { profile: unknown };
  return ProfileData.parse(body.profile);
}
const texts = (facts: ProfileFact[]) => facts.map((f) => f.text).sort();
const eventPreview = "view=event&event_id=" + everyone + "&version=";

async function previewDraft() {
  const room = sample(db);
  const id = room.member();
  const friend = room.member();
  const cover = await createFact(room.service, id);
  const interest = await createFact(room.service, id, "interests", interestText);
  expect((await room.edit(id, interest, { audience: "event" })).status).toBe(200);
  return { room, id, friend, cover };
}

describe("个人说明书草稿预览", () => {
  let draft: Awaited<ReturnType<typeof previewDraft>>;
  beforeEach(async () => {
    draft = await previewDraft();
  });

  it("只允许本人预览，必须核验指定活动，不能替其他人看草稿", async () => {
    const { room, id, friend } = draft;
    const event = "view=event&version=draft";
    expect((await room.preview(null, "view=owner&version=draft")).status).toBe(401);
    expect((await room.preview(id, event)).status).toBe(422);
    expect((await room.preview(id, event + "&event_id=" + otherRoom)).status).toBe(403);
    expect((await room.preview(id, "view=owner&version=draft&user_id=" + friend)).status).toBe(422);
  });

  it("本人以访客身份预览草稿时，隐藏同场兴趣和联系方式", async () => {
    const { room, id } = draft;
    const visitor = await profile(await room.preview(id, "view=anyone&version=draft"));
    expect(texts(visitor.facts)).toEqual([coverText]);
    expect(visitor.meta.view).toBe("anyone");
    expect(visitor.layout.blocks.map((b) => b.type)).not.toContain("contact");
  });
});

describe("发布版预览", () => {
  let published: Awaited<ReturnType<typeof previewDraft>>;
  beforeEach(async () => {
    published = await previewDraft();
    await published.room.service.publish(published.id, false);
  });

  it("同场预览和同场成员实际看到的内容一致，未开放外链时没有可下载公开版", async () => {
    const { room, id, friend } = published;
    const shared = await profile(await room.preview(id, eventPreview + "published"));
    expect(shared).toEqual(await profile(await room.page(friend, id)));
    expect(texts(shared.facts)).toEqual([coverText, interestText].sort());
    expect((await room.preview(id, "view=anyone&version=published")).status).toBe(404);
  });

  it("发布后编辑只改变本人的草稿，同场成员仍看到发布版", async () => {
    const { room, id, friend, cover } = published;
    const edit = await room.edit(id, cover, { data: { headline: "草稿中" }, text: "草稿中" });
    expect(edit.status).toBe(200);
    const own = await profile(await room.preview(id, "view=owner&version=draft"));
    expect(texts(own.facts)).toContain("草稿中");
    const shared = await profile(await room.page(friend, id));
    expect(texts(shared.facts)).toEqual([coverText, interestText].sort());
    expect(texts(shared.facts)).not.toContain("草稿中");
  });
});

it("按指定活动打开不能借用另一场共同身份，发布版外链关闭后其他活动不兜底放行", async () => {
  const { room, user_id, viewer_id } = await pair(db);
  await room.service.publish(user_id, false);
  const url = "/profiles/" + room.person(user_id).handle + "/page?event_id=";
  expect((await room.action(viewer_id, url + everyone)).status).toBe(200);
  expect((await room.action(viewer_id, url + otherRoom)).status).toBe(404);
  expect((await room.action(viewer_id, url + "未知活动")).status).toBe(422);
});

it("同一个发布请求只记一版，撤回后不能用旧请求恢复外链或重新授权", async () => {
  const room = sample(db);
  const id = room.member();
  await createFact(room.service, id);
  const input = {
    public_page: true,
    request_id: randomUUID(),
    draft_version: (await room.service.view(id)).draft_version,
  };
  const responses = await Promise.all([room.publish(id, input), room.publish(id, input)]);
  for (const response of responses)
    expect(await response.json()).toMatchObject({ pub_no: 1, public_page: true });
  expect(room.count.default).toBe(1);
  expect((await room.publish(id, { ...input, public_page: false })).status).toBe(409);
  expect(
    (await room.publish(id, { ...input, request_id: randomUUID(), draft_version: 0 })).status,
  ).toBe(409);
  await room.api.unpublish({ user_id: id });
  await room.api.unpublish({ user_id: id });
  expect((await room.publish(id, input)).status).toBe(409);
  expect(await room.service.published(id)).toBeNull();
  const history = await db.select().from(publications).where(eq(publications.userId, id));
  expect(history).toHaveLength(1);
  const messages = await db.select().from(outbox).where(eq(outbox.key, id));
  expect(messages.filter((m) => m.topic === "profile.published")).toHaveLength(1);
  expect(messages.filter((m) => m.topic === "profile.withdrawn")).toHaveLength(1);
});

it("已有发布后收紧再放宽，在本人重发前不得通过旧请求、预览或详情绕开", async () => {
  const room = sample(db);
  const id = room.member();
  const fact = await createFact(room.service, id);
  const body = { public_page: true, request_id: randomUUID() };
  expect((await room.publish(id, body)).status).toBe(200);
  await room.edit(id, fact, { audience: "owner", aiUse: ["build"] });
  await room.edit(id, fact, { audience: "public", aiUse: ["match_cite", "match_rank"] });
  const old = await room.publish(id, body);
  expect(await old.json()).toMatchObject({ pub_no: 1, public_profile: { facts: [] } });
  expect((await profile(await room.preview(id, "view=anyone&version=published"))).facts).toEqual(
    [],
  );
  expect((await room.service.published(id))?.facts[0]).toMatchObject({
    audience: "owner",
    aiUse: [],
  });
  const fresh = await room.publish(id, { ...body, request_id: randomUUID() });
  expect(await fresh.json()).toMatchObject({
    pub_no: 2,
    public_profile: { facts: [{ text: coverText }] },
  });
});

it("修改用途不等于确认推断，也不会替用户发出推荐授权", async () => {
  const room = sample(db);
  const id = room.member();
  await createFact(room.service, id);
  const input = ProposeInput.parse({
    ops: [
      {
        op: "add",
        block: "interests",
        text: "可能喜欢山地跑",
        origin: "inferred",
        value: { title: "山地跑" },
      },
    ],
  });
  const result = await room.service.propose(id, input, { actor: "ai" });
  const fact = result.applied[0]!.fact_id!;
  const response = await room.edit(id, fact, { aiUse: ["build", "match_rank"] });
  expect(response.status).toBe(200);
  const draft = await room.service.view(id);
  expect(draft.profile.facts.find((f) => f.id === fact)).toMatchObject({
    status: "draft",
    aiUse: ["build", "match_rank"],
  });
  expect((await room.edit(id, fact, { aiUse: ["unknown"] })).status).toBe(422);
  expect((await room.edit(id, fact, { aiUse: ["match_rank", "match_rank"] })).status).toBe(422);
  expect((await room.edit(id, fact, {})).status).toBe(422);
  expect(room.count.default).toBe(0);
});

it("仅有本人确认的兴趣也能发布，草稿未确认的兴趣不能单独解锁", async () => {
  const room = sample(db);
  const id = room.member();
  const interest = await createFact(room.service, id, "interests", interestText);
  await room.service.confirm(id, [interest]);
  const published = await room.publish(id, { public_page: false });
  expect(published.status).toBe(200);
  const actual = await room.service.published(id);
  expect(texts(actual!.facts)).toEqual([interestText]);
});

it("调整受众、关闭部分用途和撤回单条事实分别通知索引，不带个人内容或重复撤回", async () => {
  const room = sample(db);
  const id = room.member();
  const fact = await createFact(room.service, id);
  await room.service.publish(id);
  await room.service.userEdit(id, fact, { audience: "owner", aiUse: ["build"] });
  await room.service.userEdit(id, fact, { audience: "owner", aiUse: ["build"] });
  await room.service.userEdit(id, fact, { audience: "event" });
  await room.service.reject(id, [fact]);
  await room.service.reject(id, [fact]);
  const rows = await db.select().from(outbox).where(eq(outbox.key, id));
  const reference = { user_id: id, fact_ids: [fact] };
  const changes = rows
    .filter((row) => row.topic === "profile.fact.changed")
    .map((row) => row.payload);
  const expected = ["audience_tightened", "ai_use_changed", "audience_loosened"].map((change) => ({
    ...reference,
    event_id: null,
    change,
  }));
  expect(changes).toHaveLength(3);
  expect(changes).toEqual(expect.arrayContaining(expected));
  const removed = rows.filter((row) => row.topic === "profile.withdrawn").map((row) => row.payload);
  expect(removed).toEqual([reference]);
  expect(JSON.stringify(rows.map((row) => row.payload))).not.toContain(coverText);
});

it("活动首页不把自动创建的空布局算草稿；发布后续写不改变状态，撤回后保留草稿", async () => {
  const room = sample(db);
  const user_id = room.member();
  const state = () => room.api.home({ user_id });
  expect(await state()).toEqual({ state: "empty" });
  await room.service.view(user_id);
  expect(await state()).toEqual({ state: "empty" });
  const fact = await createFact(room.service, user_id);
  expect(await state()).toEqual({ state: "draft" });
  await room.service.publish(user_id);
  await room.service.userEdit(user_id, fact, { text: "还在核对的新方向" });
  expect(await state()).toEqual({ state: "published" });
  await room.api.unpublish({ user_id });
  expect(await state()).toEqual({ state: "draft" });
  await room.service.reject(user_id, [fact]);
  expect(await state()).toEqual({ state: "empty" });
});
