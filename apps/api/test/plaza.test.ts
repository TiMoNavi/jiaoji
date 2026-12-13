import { randomUUID } from "node:crypto";
import { eventPostImages, users } from "@jiaoji/db";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { EventPhotos, EventPost, OwnedEvent, PostComment, PostPage } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { createEventModule } from "../src/events";

const origin = "https://jiaoji.test";
let clockNow = new Date("2026-12-11T00:00:00Z");
/** 一张最小的 PNG（文件头对就行，服务端只认前几个字节） */
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

describe("活动广场", () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>;
  let db: Db;
  let app: ReturnType<typeof createApp>["app"];
  let owner: string;
  let member: string;
  let outsider: string;
  let eventId: string;
  let code: string;

  beforeAll(async () => {
    testDb = await createTestDb();
    db = testDb.db as unknown as Db;
    const events = createEventModule(
      db,
      async (request) => request.headers.get("X-Test-User"),
      origin,
      { clock: () => clockNow },
    );
    app = createApp([events.register]).app;
    owner = await person("主办方");
    member = await person("成员小林");
    outsider = await person("路人");
    const draft = await call(owner, "POST", "/events", {
      title: "广场测试活动",
      description: "测试",
      starts_at: "2027-03-20T09:00:00+08:00",
      ends_at: "2027-03-21T18:00:00+08:00",
      location: "杭州",
      kind: "casual",
    });
    eventId = OwnedEvent.parse(await draft.json()).id;
    const published = OwnedEvent.parse(
      await (await call(owner, "POST", `/events/${eventId}/publish`)).json(),
    );
    code = published.code!;
    expect((await call(member, "POST", `/invites/${code}/join`)).status).toBe(200);
  }, 60_000);

  afterAll(async () => testDb?.pg.close());

  async function person(name: string) {
    const id = randomUUID();
    await db.insert(users).values({ id, displayName: name, ageBand: "adult" });
    return id;
  }

  function call(userId: string | null, method: string, path: string, body?: unknown) {
    return app.request(`${origin}/api${path}`, {
      method,
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        ...(userId ? { "X-Test-User": userId } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }

  function upload(userId: string, bytes: Uint8Array = PNG, query = "w=800&h=600") {
    return app.request(`${origin}/api/events/${eventId}/images?${query}`, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "image/png", "X-Test-User": userId },
      body: bytes,
    });
  }

  async function post(userId: string, body: unknown) {
    const response = await call(userId, "POST", `/events/${eventId}/posts`, body);
    return {
      status: response.status,
      json: (await response.json()) as { id: string } & Record<string, unknown>,
    };
  }

  it("成员和主办方能发帖，列表里置顶的排最前，其余按时间倒序", async () => {
    const first = await post(member, { body: "第一条：大家好" });
    expect(first.status).toBe(201);
    const parsed = EventPost.parse(first.json);
    expect(parsed).toMatchObject({
      author: { display_name: "成员小林", role: "member" },
      like_count: 0,
      can_delete: true,
      can_pin: false,
    });
    clockNow = new Date(clockNow.getTime() + 60_000);
    const second = await post(owner, { body: "主办方：集合时间改到 9 点" });
    expect(second.status).toBe(201);
    clockNow = new Date(clockNow.getTime() + 60_000);
    const third = await post(member, { body: "第三条" });

    // 主办方置顶最早的那条
    const pinned = await call(owner, "PUT", `/events/${eventId}/posts/${first.json.id}/pin`, {
      pinned: true,
    });
    expect(pinned.status).toBe(200);

    const page = PostPage.parse(
      await (await call(member, "GET", `/events/${eventId}/posts`)).json(),
    );
    expect(page.items.map((item) => item.id)).toEqual([
      first.json.id,
      third.json.id,
      second.json.id,
    ]);
    expect(page.items[0]).toMatchObject({ pinned: true });
    expect(page.items[2]).toMatchObject({
      author: { role: "organizer" },
      can_delete: false,
      can_pin: false,
    });
    expect(page.next_cursor).toBeNull();
  });

  it("没入场的人、没登录的人看不了也发不了", async () => {
    expect((await call(outsider, "GET", `/events/${eventId}/posts`)).status).toBe(403);
    expect((await call(null, "GET", `/events/${eventId}/posts`)).status).toBe(401);
    expect((await post(outsider, { body: "我想发" })).status).toBe(403);
    expect((await call(outsider, "GET", `/events/${eventId}/photos`)).status).toBe(403);
  });

  it("退出活动后立刻看不到，写请求必须来自本站", async () => {
    const leaver = await person("中途退出的人");
    expect((await call(leaver, "POST", `/invites/${code}/join`)).status).toBe(200);
    expect((await call(leaver, "GET", `/events/${eventId}/posts`)).status).toBe(200);
    expect((await call(leaver, "POST", `/events/${eventId}/leave`)).status).toBe(204);
    expect((await call(leaver, "GET", `/events/${eventId}/posts`)).status).toBe(403);

    const foreign = await app.request(`${origin}/api/events/${eventId}/posts`, {
      method: "POST",
      headers: {
        Origin: "https://evil.test",
        "Content-Type": "application/json",
        "X-Test-User": member,
      },
      body: JSON.stringify({ body: "跨站" }),
    });
    expect(foreign.status).toBe(403);
  });

  it("正文和图片至少要有一样，太长的拒绝", async () => {
    expect((await post(member, { body: "   " })).status).toBe(422);
    expect((await post(member, { body: "字".repeat(2001) })).status).toBe(422);
  });

  it("联系方式不能出现在帖子和评论里", async () => {
    for (const text of [
      "加我微信 abc_123456",
      "打我电话 13812345678",
      "发到 a@b.com",
      "我的 [手机号1]",
    ]) {
      const response = await post(member, { body: text });
      expect(response.status, text).toBe(422);
    }
    const ok = await post(member, { body: "第四条：有人一起拼车吗" });
    const comment = await call(member, "POST", `/events/${eventId}/posts/${ok.json.id}/comments`, {
      body: "私我 13812345678",
    });
    expect(comment.status).toBe(422);
  });

  it("图片先上传再发帖，只有本场的人看得到，别人的图不能拿来用", async () => {
    const uploaded = await upload(member);
    expect(uploaded.status).toBe(201);
    const image = (await uploaded.json()) as { id: string; width: number; height: number };
    expect(image).toMatchObject({ width: 800, height: 600 });

    // 没发出去之前只有传的人看得到
    const path = `/events/${eventId}/images/${image.id}`;
    expect((await call(member, "GET", path)).status).toBe(200);
    expect((await call(owner, "GET", path)).status).toBe(404);

    // 别人不能拿我的图发帖
    expect((await post(owner, { image_ids: [image.id] })).status).toBe(422);

    const created = await post(member, { body: "活动现场", image_ids: [image.id] });
    expect(created.status).toBe(201);
    expect(EventPost.parse(created.json).images).toEqual([image]);
    // 同一张图不能挂第二次
    expect((await post(member, { image_ids: [image.id] })).status).toBe(422);

    const served = await call(owner, "GET", path);
    expect(served.status).toBe(200);
    expect(served.headers.get("Content-Type")).toBe("image/png");
    expect(served.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(served.headers.get("Cache-Control")).toContain("private");
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(PNG);
    expect((await call(outsider, "GET", path)).status).toBe(403);

    // 相册里有这张图
    const photos = EventPhotos.parse(
      await (await call(owner, "GET", `/events/${eventId}/photos`)).json(),
    );
    expect(photos.items.map((item) => item.id)).toContain(image.id);
  });

  it("只收图片：文件头不对、空文件、太大的都拒绝", async () => {
    expect(
      (await upload(member, new TextEncoder().encode("<script>alert(1)</script>"))).status,
    ).toBe(422);
    expect((await upload(member, new Uint8Array())).status).toBe(422);
    const big = new Uint8Array(1_600_000);
    big.set(PNG);
    expect((await upload(member, big)).status).toBe(413);
    expect((await upload(outsider)).status).toBe(403);
  });

  it("没发出去的图过了一小时会被清掉", async () => {
    const stale = await person("传了没发的人");
    expect((await call(stale, "POST", `/invites/${code}/join`)).status).toBe(200);
    const uploaded = (await (await upload(stale)).json()) as { id: string };
    clockNow = new Date(clockNow.getTime() + 61 * 60 * 1000);
    expect((await upload(stale)).status).toBe(201);
    const rows = await db.select().from(eventPostImages).where(eq(eventPostImages.id, uploaded.id));
    expect(rows).toHaveLength(0);
  });

  it("点赞是个开关，评论按时间排，本人和主办方能删", async () => {
    const created = await post(member, { body: "来评论和点赞" });
    const postId = created.json.id as string;

    const liked = await call(owner, "POST", `/events/${eventId}/posts/${postId}/like`);
    expect(await liked.json()).toEqual({ liked: true, like_count: 1 });
    const unliked = await call(owner, "POST", `/events/${eventId}/posts/${postId}/like`);
    expect(await unliked.json()).toEqual({ liked: false, like_count: 0 });

    const mine = PostComment.parse(
      await (
        await call(member, "POST", `/events/${eventId}/posts/${postId}/comments`, {
          body: "自己先评一条",
        })
      ).json(),
    );
    clockNow = new Date(clockNow.getTime() + 1000);
    const theirs = PostComment.parse(
      await (
        await call(owner, "POST", `/events/${eventId}/posts/${postId}/comments`, {
          body: "主办方回复",
        })
      ).json(),
    );
    const list = (await (
      await call(member, "GET", `/events/${eventId}/posts/${postId}/comments`)
    ).json()) as {
      items: PostComment[];
    };
    expect(list.items.map((item) => item.body)).toEqual(["自己先评一条", "主办方回复"]);
    expect(list.items.map((item) => item.can_delete)).toEqual([true, false]);

    const refreshed = PostPage.parse(
      await (await call(member, "GET", `/events/${eventId}/posts`)).json(),
    );
    expect(refreshed.items.find((item) => item.id === postId)).toMatchObject({
      comment_count: 2,
      liked: false,
    });

    // 成员不能删主办方的评论，主办方可以删成员的
    const base = `/events/${eventId}/posts/${postId}/comments`;
    expect((await call(member, "DELETE", `${base}/${theirs.id}`)).status).toBe(403);
    expect((await call(owner, "DELETE", `${base}/${mine.id}`)).status).toBe(204);
  });

  it("帖子只有作者和主办方能删，置顶只有主办方，删了图片评论一起没", async () => {
    const other = await person("另一位成员");
    expect((await call(other, "POST", `/invites/${code}/join`)).status).toBe(200);
    const uploaded = (await (await upload(member)).json()) as { id: string };
    const created = await post(member, { body: "要被删的帖子", image_ids: [uploaded.id] });
    const postId = created.json.id as string;
    await call(other, "POST", `/events/${eventId}/posts/${postId}/comments`, { body: "沙发" });

    expect((await call(other, "DELETE", `/events/${eventId}/posts/${postId}`)).status).toBe(403);
    expect(
      (await call(member, "PUT", `/events/${eventId}/posts/${postId}/pin`, { pinned: true }))
        .status,
    ).toBe(403);
    expect((await call(owner, "DELETE", `/events/${eventId}/posts/${postId}`)).status).toBe(204);

    expect((await call(other, "GET", `/events/${eventId}/images/${uploaded.id}`)).status).toBe(404);
    expect((await call(other, "GET", `/events/${eventId}/posts/${postId}/comments`)).status).toBe(
      404,
    );
  });

  it("别的活动的帖子不能通过本活动的路径访问", async () => {
    const draft = OwnedEvent.parse(
      await (
        await call(owner, "POST", "/events", {
          title: "另一场",
          description: "x",
          starts_at: "2027-04-01T09:00:00+08:00",
          ends_at: "2027-04-01T18:00:00+08:00",
          location: "上海",
          kind: "casual",
        })
      ).json(),
    );
    await call(owner, "POST", `/events/${draft.id}/publish`);
    const created = await post(member, { body: "只属于第一场" });
    expect(
      (await call(owner, "DELETE", `/events/${draft.id}/posts/${created.json.id}`)).status,
    ).toBe(404);
    // 没发布的活动没有广场
    const unpublished = OwnedEvent.parse(
      await (await call(owner, "POST", "/events", { title: "草稿" })).json(),
    );
    expect((await call(owner, "GET", `/events/${unpublished.id}/posts`)).status).toBe(404);
  });

  it("发帖有频率限制", async () => {
    const spammer = await person("刷屏的人");
    expect((await call(spammer, "POST", `/invites/${code}/join`)).status).toBe(200);
    for (let i = 0; i < 20; i += 1) {
      expect((await post(spammer, { body: `第 ${i} 条` })).status).toBe(201);
    }
    expect((await post(spammer, { body: "第 21 条" })).status).toBe(429);
    clockNow = new Date(clockNow.getTime() + 61 * 60 * 1000);
    expect((await post(spammer, { body: "过了一小时" })).status).toBe(201);
  });

  it("列表分页", async () => {
    const page1 = PostPage.parse(
      await (await call(owner, "GET", `/events/${eventId}/posts`)).json(),
    );
    expect(page1.items).toHaveLength(20);
    expect(page1.next_cursor).toBe("20");
    const page2 = PostPage.parse(
      await (
        await call(owner, "GET", `/events/${eventId}/posts?cursor=${page1.next_cursor}`)
      ).json(),
    );
    expect(page2.items.length).toBeGreaterThan(0);
    const ids = new Set([...page1.items, ...page2.items].map((item) => item.id));
    expect(ids.size).toBe(page1.items.length + page2.items.length);
  });
});
