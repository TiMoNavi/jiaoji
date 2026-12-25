import { randomUUID } from "node:crypto";
import { conversations, messages } from "@jiaoji/agent/db";
import { users } from "@jiaoji/identity/db";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { EventDraftView, OwnedEvent } from "@jiaoji/schema";
import type { EventDraftOp } from "@jiaoji/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "@jiaoji/server";
import { createEventModule } from "./support/local/events";

const origin = "https://jiaoji.test";

describe("对话里起草活动的工具", () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>;
  let db: Db;
  let events: ReturnType<typeof createEventModule>;
  let app: ReturnType<typeof createApp>["app"];

  beforeAll(async () => {
    testDb = await createTestDb();
    db = testDb.db as unknown as Db;
    events = createEventModule(db, async (request) => request.headers.get("X-Test-User"), origin);
    app = createApp([events.register]).app;
  }, 60_000);

  afterAll(async () => testDb?.pg.close());

  const tool = (name: string) => events.tools.find((entry) => entry.definition.name === name)!;

  /** 一场新对话：主办方说了这些话 */
  async function chat(said: string[], module = "event") {
    const userId = randomUUID();
    await db.insert(users).values({ id: userId, displayName: "主办方", ageBand: "adult" });
    const conversationId = randomUUID();
    await db.insert(conversations).values({ id: conversationId, userId, module });
    for (const [index, content] of said.entries()) {
      await db.insert(messages).values({ conversationId, seq: index + 1, role: "user", content });
    }
    return { owner: { userId, conversationId, turn: 1 }, userId, conversationId };
  }

  const draftOf = async (owner: Parameters<ReturnType<typeof tool>["run"]>[0]) =>
    EventDraftView.parse(await tool("event_get_draft").run(owner, {}));

  const propose = async (
    owner: Parameters<ReturnType<typeof tool>["run"]>[0],
    ops: EventDraftOp[],
  ) =>
    (await tool("event_propose").run(owner, { ops })) as {
      applied: string[];
      rejected: { field: string; reason: string }[];
      draft: EventDraftView;
    };

  it("第一次读草稿时自动新建，之后读到的是同一份", async () => {
    const { owner } = await chat([]);
    const first = await draftOf(owner);
    expect(first.missing).toEqual(["名称", "简介", "开始时间", "结束时间", "地点"]);
    expect((await draftOf(owner)).event_id).toBe(first.event_id);
  });

  it("只能在办活动的对话里用，也不能用别人的对话", async () => {
    const profile = await chat([], "profile");
    await expect(tool("event_get_draft").run(profile.owner, {})).rejects.toThrow();
    const mine = await chat([]);
    const other = await chat([]);
    await expect(
      tool("event_get_draft").run({ ...mine.owner, userId: other.userId }, {}),
    ).rejects.toThrow();
  });

  it("文案可以由 AI 起草", async () => {
    const { owner } = await chat(["想办个读书会"]);
    const result = await propose(owner, [
      { field: "title", value: "周末读书会", origin: "ai" },
      { field: "keywords", value: ["读书", "聊天"], origin: "ai" },
      { field: "kind", value: "casual", origin: "ai" },
    ]);
    expect(result.rejected).toEqual([]);
    expect(result.draft.info.title).toBe("周末读书会");
    expect(result.draft.kind).toBe("casual");
  });

  it("草稿的活动类型先进入预览，主办方确认后才保存", async () => {
    const { owner, userId, conversationId } = await chat(["想办个读书会"]);
    const result = await propose(owner, [
      { field: "title", value: "周末读书会", origin: "ai" },
      { field: "kind", value: "academic", origin: "ai" },
    ]);
    expect(result.rejected).toEqual([]);
    expect(result.draft.info.title).toBe("周末读书会");
    expect(result.draft.kind).toBe("academic");
    expect(result.draft.pending_changes).toBe(true);

    const preview = (await (
      await app.request(`${origin}/api/events/by-conversation/${conversationId}`, {
        headers: { "X-Test-User": userId },
      })
    ).json()) as { id: string; pending?: { id: string }; kind: string };
    expect(preview.kind).toBe("academic");
    expect(preview.pending).toBeDefined();

    const before = await app.request(`${origin}/api/events/${result.draft.event_id}`, {
      headers: { "X-Test-User": userId },
    });
    expect(((await before.json()) as { kind: string }).kind).toBe("custom");

    const confirmed = await app.request(
      `${origin}/api/events/${result.draft.event_id}/conversation/${conversationId}/review`,
      {
        method: "POST",
        headers: {
          Origin: origin,
          "X-Test-User": userId,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ id: preview.pending!.id, apply: true }),
      },
    );
    expect(confirmed.status).toBe(200);
    expect(((await confirmed.json()) as { kind: string }).kind).toBe("academic");
  });

  it("事实不能由 AI 编：没有原话、原话对不上，都会被拒绝", async () => {
    const { owner } = await chat(["想在杭州办个读书会，下周六下午两点"]);
    const result = await propose(owner, [
      { field: "location", value: "西湖边", origin: "ai" },
      { field: "fee", value: "免费", origin: "said" },
      { field: "capacity", value: 30, origin: "said", quote: "限三十人" },
      { field: "notes", value: ["自带书"], origin: "ai", quote: "想在杭州办个读书会" },
    ]);
    expect(result.applied).toEqual([]);
    expect(result.rejected.map((item) => item.field)).toEqual([
      "location",
      "fee",
      "capacity",
      "notes",
    ]);
    expect(result.draft.info.location).toBe("");
  });

  it("有主办方的原话就能写；标点和空格不同也认", async () => {
    const { owner } = await chat(["想在杭州 办个读书会，下周六下午两点！"]);
    const result = await propose(owner, [
      {
        field: "location",
        value: "杭州",
        origin: "said",
        quote: "想在杭州办个读书会",
      },
      {
        field: "starts_at",
        value: "2027-03-20T14:00:00+08:00",
        origin: "said",
        quote: "下周六下午两点",
      },
    ]);
    expect(result.rejected).toEqual([]);
    expect(result.applied).toEqual(["location", "starts_at"]);
    expect(result.draft.info.location).toBe("杭州");
  });

  it("原话只认主办方自己说的，AI 说过的不算", async () => {
    const { owner, conversationId } = await chat(["想办个读书会"]);
    await db
      .insert(messages)
      .values({ conversationId, seq: 2, role: "assistant", content: "地点定在西湖边怎么样？" });
    const result = await propose(owner, [
      { field: "location", value: "西湖边", origin: "said", quote: "地点定在西湖边怎么样" },
    ]);
    expect(result.rejected).toHaveLength(1);
  });

  it("联系方式不能写进页面", async () => {
    const { owner } = await chat(["报名找小李，微信 abc12345，电话 13800000000"]);
    const result = await propose(owner, [
      {
        field: "notes",
        value: ["咨询电话 13800000000"],
        origin: "said",
        quote: "电话 13800000000",
      },
      { field: "organizer_name", value: "[手机号1]", origin: "said", quote: "报名找小李" },
    ]);
    expect(result.applied).toEqual([]);
    expect(result.rejected.map((item) => item.reason)).toEqual([
      "联系方式不写进活动页面，请换个说法",
      "联系方式不写进活动页面，请换个说法",
    ]);
  });

  it("面向人群不能写进公开文字", async () => {
    const { owner } = await chat([]);
    const result = await propose(owner, [
      { field: "audience", value: "学生和独立开发者", origin: "ai" },
      { field: "description", value: "活动面向学生和独立开发者，两天做硬件。", origin: "ai" },
      { field: "subtitle", value: "适合所有爱折腾的人", origin: "ai" },
      { field: "keywords", value: ["硬件", "欢迎新手朋友"], origin: "ai" },
      { field: "title", value: "硬件黑客松", origin: "ai" },
    ]);
    expect(result.applied).toEqual(["audience", "title"]);
    expect(result.rejected.map((item) => item.field)).toEqual([
      "description",
      "subtitle",
      "keywords",
    ]);
    // 已经写过面向人群，后面单独写简介也一样
    const again = await propose(owner, [
      { field: "description", value: "给学生和独立开发者的两天。", origin: "ai" },
      { field: "subtitle", value: "面向新能源产业链的论坛", origin: "ai" },
      { field: "description", value: "两天时间，把想法做成硬件。", origin: "ai" },
    ]);
    expect(again.rejected.map((item) => item.field)).toEqual(["description", "subtitle"]);
    expect(again.applied).toEqual(["description"]);
  });

  it("格式不对、时间倒挂会说明原因", async () => {
    const { owner } = await chat(["周六下午两点到五点，限三十人"]);
    const wrong = await propose(owner, [
      { field: "capacity", value: "三十", origin: "said", quote: "限三十人" },
    ]);
    expect(wrong.rejected[0]?.reason).toContain("格式");
    const reversed = await propose(owner, [
      { field: "starts_at", value: "2027-03-20T17:00:00+08:00", origin: "said", quote: "下午两点" },
      { field: "ends_at", value: "2027-03-20T14:00:00+08:00", origin: "said", quote: "到五点" },
    ]);
    expect(reversed.applied).toEqual([]);
    expect(reversed.rejected[0]?.reason).toBe("结束时间要晚于开始时间");
  });

  it("可以清空选填项；类型不能清空", async () => {
    const { owner } = await chat([]);
    await propose(owner, [{ field: "subtitle", value: "先写一个", origin: "ai" }]);
    const cleared = await propose(owner, [
      { field: "subtitle", value: "", origin: "ai" },
      { field: "kind", value: null, origin: "ai" },
    ]);
    expect(cleared.applied).toEqual(["subtitle"]);
    expect(cleared.rejected.map((item) => item.field)).toEqual(["kind"]);
    expect(cleared.draft.info.subtitle).toBe("");
  });

  it("全部填好后没有缺项，发布仍要主办方自己点", async () => {
    const { owner, userId } = await chat([
      "周末读书会，3 月 20 日下午两点到五点，在杭州西湖边，带一本书来聊聊",
    ]);
    const quote = "周末读书会，3 月 20 日下午两点到五点，在杭州西湖边，带一本书来聊聊";
    const result = await propose(owner, [
      { field: "title", value: "周末读书会", origin: "ai" },
      { field: "description", value: "带一本书来聊聊。", origin: "ai" },
      { field: "starts_at", value: "2027-03-20T14:00:00+08:00", origin: "said", quote },
      { field: "ends_at", value: "2027-03-20T17:00:00+08:00", origin: "said", quote },
      { field: "location", value: "杭州西湖边", origin: "said", quote },
    ]);
    expect(result.rejected).toEqual([]);
    expect(result.draft.missing).toEqual([]);
    expect(result.draft.status).toBe("draft");
    expect(events.tools.map((entry) => entry.definition.name)).not.toContain("event_publish");
    // 主办方在界面上发布
    const published = await app.request(`${origin}/api/events/${result.draft.event_id}/publish`, {
      method: "POST",
      headers: { Origin: origin, "X-Test-User": userId },
    });
    expect(OwnedEvent.parse(await published.json()).status).toBe("published");
  });

  it("右栏按对话读到草稿，别人读不到", async () => {
    const { owner, userId, conversationId } = await chat([]);
    const draft = await draftOf(owner);
    const read = (user: string) =>
      app.request(`${origin}/api/events/by-conversation/${conversationId}`, {
        headers: { "X-Test-User": user },
      });
    const response = await read(userId);
    expect(response.status).toBe(200);
    expect(OwnedEvent.parse(await response.json()).id).toBe(draft.event_id);
    expect((await read(randomUUID())).status).toBe(404);
    expect(
      (await app.request(`${origin}/api/events/by-conversation/${conversationId}`)).status,
    ).toBe(401);
  });
  it("发布后的对话先生成待确认修改，确认后更新原活动", async () => {
    const quote = "读书会，2027年3月20日下午两点到五点，在杭州西湖边";
    const { owner, userId } = await chat([quote]);
    const draft = await draftOf(owner);
    const initial = await propose(owner, [
      { field: "title", value: "周末读书会", origin: "ai" },
      { field: "description", value: "带一本书来聊聊。", origin: "ai" },
      { field: "starts_at", value: "2027-03-20T14:00:00+08:00", origin: "said", quote },
      { field: "ends_at", value: "2027-03-20T17:00:00+08:00", origin: "said", quote },
      { field: "location", value: "杭州西湖边", origin: "said", quote },
    ]);
    expect(initial.rejected).toEqual([]);
    const publish = await app.request(`${origin}/api/events/${draft.event_id}/publish`, {
      method: "POST",
      headers: { Origin: origin, "X-Test-User": userId },
    });
    expect(publish.status).toBe(200);
    const changed = await propose(owner, [
      { field: "title", value: "杭州周末读书会", origin: "ai" },
    ]);
    expect(changed.rejected).toEqual([]);
    expect(changed.draft.status).toBe("published");
    expect(changed.draft.info.title).toBe("杭州周末读书会");
    const event = (await (
      await app.request(`${origin}/api/events/${draft.event_id}`, {
        headers: { "X-Test-User": userId },
      })
    ).json()) as { info: { title: string }; code: string };
    expect(event.info.title).toBe("周末读书会");
    const review = (await (
      await app.request(`${origin}/api/events/by-conversation/${owner.conversationId}`, {
        headers: { "X-Test-User": userId },
      })
    ).json()) as { pending?: { id: string } };
    expect(review.pending).toBeDefined();
    const confirmed = await app.request(
      `${origin}/api/events/${draft.event_id}/conversation/${owner.conversationId}/review`,
      {
        method: "POST",
        headers: { Origin: origin, "X-Test-User": userId, "Content-Type": "application/json" },
        body: JSON.stringify({ id: review.pending!.id, apply: true }),
      },
    );
    expect(confirmed.status).toBe(200);
    expect(((await confirmed.json()) as { info: { title: string } }).info.title).toBe(
      "杭州周末读书会",
    );
    const anotherOwner = await chat([quote]);
    const anotherDraft = await draftOf(anotherOwner.owner);
    const initialAgain = await propose(anotherOwner.owner, [
      { field: "title", value: "周末读书会", origin: "ai" },
      { field: "description", value: "带一本书来聊聊。", origin: "ai" },
      { field: "starts_at", value: "2027-03-20T14:00:00+08:00", origin: "said", quote },
      { field: "ends_at", value: "2027-03-20T17:00:00+08:00", origin: "said", quote },
      { field: "location", value: "杭州西湖边", origin: "said", quote },
    ]);
    expect(initialAgain.rejected).toEqual([]);
    const publishedAgain = await app.request(
      `${origin}/api/events/${anotherDraft.event_id}/publish`,
      {
        method: "POST",
        headers: { Origin: origin, "X-Test-User": anotherOwner.userId },
      },
    );
    expect(publishedAgain.status).toBe(200);
    const pendingAgain = await propose(anotherOwner.owner, [
      { field: "title", value: "新标题", origin: "ai" },
    ]);
    expect(pendingAgain.rejected).toEqual([]);
    const pendingView = (await (
      await app.request(`${origin}/api/events/by-conversation/${anotherOwner.conversationId}`, {
        headers: { "X-Test-User": anotherOwner.userId },
      })
    ).json()) as { pending?: { id: string } };
    const discarded = await app.request(
      `${origin}/api/events/${anotherDraft.event_id}/conversation/${anotherOwner.conversationId}/review`,
      {
        method: "POST",
        headers: {
          Origin: origin,
          "X-Test-User": anotherOwner.userId,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ id: pendingView.pending!.id, apply: false }),
      },
    );
    expect(discarded.status).toBe(200);
    const afterDiscard = (await (
      await app.request(`${origin}/api/events/by-conversation/${anotherOwner.conversationId}`, {
        headers: { "X-Test-User": anotherOwner.userId },
      })
    ).json()) as { pending?: { id: string }; info: { title: string } };
    expect(afterDiscard.pending).toBeUndefined();
    expect(afterDiscard.info.title).toBe("周末读书会");
  });
});
