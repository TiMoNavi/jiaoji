import { randomUUID } from "node:crypto";
import { eventPostImages, eventPosts } from "@jiaoji/event/db";
import { users } from "@jiaoji/identity/db";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { EventPhotos, EventPost, OwnedEvent, PostComment, PostPage } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "@jiaoji/server";
import { createEventModule } from "./support/local/events";
import { createMemoryObjectStore } from "@jiaoji/server";

const origin = "https://jiaoji.test";
let clockNow = new Date("2026-12-11T00:00:00Z");
/** 一张最小的 PNG（文件头对就行，服务端只认前几个字节） */
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

describe("活动广场", () => {
  const store = createMemoryObjectStore();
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
      { clock: () => clockNow, objects: store },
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
    await db.insert(users).values({ id, displayName: name });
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

  async function seedMemberPosts(name: string, count: number) {
    const authorId = await person(name);
    expect((await call(authorId, "POST", `/invites/${code}/join`)).status).toBe(200);
    const ids = Array.from({ length: count }, () => randomUUID());
    await db.insert(eventPosts).values(
      ids.map((id, index) => ({
        id,
        eventId,
        authorId,
        body: `第 ${index + 1} 条`,
        createdAt: clockNow,
      })),
    );
    return { authorId, ids };
  }

  it("发帖有频率限制", async () => {
    const { authorId } = await seedMemberPosts("刷屏的人", 19);
    expect((await post(authorId, { body: "第 20 条" })).status).toBe(201);
    const limited = await post(authorId, { body: "第 21 条" });
    expect(limited.status).toBe(429);
    expect(limited.json).toMatchObject({ error: { code: "rate_limited" } });
    clockNow = new Date(clockNow.getTime() + 61 * 60 * 1000);
    expect((await post(authorId, { body: "过了一小时" })).status).toBe(201);
  });

  it("列表分页", async () => {
    const { authorId, ids } = await seedMemberPosts("分页的作者", 21);
    const path = `/events/${eventId}/posts?mine=1`;
    const page1 = PostPage.parse(await (await call(authorId, "GET", path)).json());
    expect(page1.items).toHaveLength(20);
    expect(page1.next_cursor).toBe("20");
    const page2 = PostPage.parse(
      await (await call(authorId, "GET", `${path}&cursor=${page1.next_cursor}`)).json(),
    );
    expect(page2.items).toHaveLength(1);
    expect(page2.next_cursor).toBeNull();
    const returned = [...page1.items, ...page2.items].map((item) => item.id);
    expect(new Set(returned)).toEqual(new Set(ids));
  });

  it("图片放在对象存储里：上传写入，删帖连图片一起删", async () => {
    const before = store.keys().length;
    const uploaded = (await (await upload(member)).json()) as { id: string };
    expect(store.keys()).toHaveLength(before + 1);
    expect(
      store.keys().some((key) => key.startsWith(`event-plaza/${eventId}/${uploaded.id}`)),
    ).toBe(true);
    const created = await post(member, { body: "带图", image_ids: [uploaded.id] });
    expect(
      (await call(member, "DELETE", `/events/${eventId}/posts/${created.json.id}`)).status,
    ).toBe(204);
    expect(store.keys()).toHaveLength(before);
  });

  it("没配对象存储时不能传图，文字帖照常", async () => {
    const bare = createEventModule(
      db,
      async (request) => request.headers.get("X-Test-User"),
      origin,
      {
        clock: () => clockNow,
      },
    );
    const bareApp = createApp([bare.register]).app;
    const response = await bareApp.request(`${origin}/api/events/${eventId}/images?w=10&h=10`, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "image/png", "X-Test-User": member },
      body: PNG,
    });
    expect(response.status).toBe(503);
    const text = await bareApp.request(`${origin}/api/events/${eventId}/posts`, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json", "X-Test-User": member },
      body: JSON.stringify({ body: "纯文字" }),
    });
    expect(text.status).toBe(201);
  });

  it("作者能改自己的帖子：改正文、换图，被去掉的图连对象一起删；别人不能改", async () => {
    const a = (await (await upload(member)).json()) as { id: string };
    const b = (await (await upload(member)).json()) as { id: string };
    const created = await post(member, { body: "初稿", image_ids: [a.id, b.id] });
    const id = created.json.id;
    expect(created.json.edited_at).toBeNull();
    const c = (await (await upload(member)).json()) as { id: string };

    // 主办方和其他成员都不能改
    const patch = (who: string, input: unknown) =>
      call(who, "PATCH", `/events/${eventId}/posts/${id}`, input);
    expect((await patch(owner, { body: "被改了", image_ids: [] })).status).toBe(403);

    clockNow = new Date(clockNow.getTime() + 60_000);
    const keysBefore = store.keys().length;
    const edited = EventPost.parse(
      await (await patch(member, { body: "改过的正文", image_ids: [c.id, a.id] })).json(),
    );
    expect(edited.body).toBe("改过的正文");
    expect(edited.images.map((image) => image.id)).toEqual([c.id, a.id]);
    expect(edited.edited_at).not.toBeNull();
    expect(edited.can_edit).toBe(true);
    // b 被去掉了：行和对象都没了；c 从待发变成了这条帖子的图
    expect(store.keys()).toHaveLength(keysBefore - 1);
    expect((await call(member, "GET", `/events/${eventId}/images/${b.id}`)).status).toBe(404);

    // 内容没变就不记“已编辑”
    const same = EventPost.parse(
      await (await patch(member, { body: "改过的正文", image_ids: [c.id, a.id] })).json(),
    );
    expect(same.edited_at).toBe(edited.edited_at);

    // 不能拿别人的图、不能改成空帖、不能带联系方式
    const others = (await (await upload(owner)).json()) as { id: string };
    expect((await patch(member, { body: "x", image_ids: [others.id] })).status).toBe(422);
    expect((await patch(member, { body: "", image_ids: [] })).status).toBe(422);
    expect((await patch(member, { body: "打 13812345678", image_ids: [] })).status).toBe(422);

    const fetched = EventPost.parse(
      await (await call(owner, "GET", `/events/${eventId}/posts/${id}`)).json(),
    );
    expect(fetched).toMatchObject({ id, body: "改过的正文", can_edit: false, can_delete: true });
  });

  it("公告只有主办方能发，列表可以只看公告或只看我发的", async () => {
    expect((await post(member, { kind: "announcement", body: "我也想发公告" })).status).toBe(403);
    const notice = await post(owner, { kind: "announcement", body: "明早 9 点签到" });
    expect(notice.status).toBe(201);
    expect(notice.json.kind).toBe("announcement");
    const mineOnly = PostPage.parse(
      await (await call(member, "GET", `/events/${eventId}/posts?mine=1`)).json(),
    );
    expect(mineOnly.items.length).toBeGreaterThan(0);
    expect(mineOnly.items.every((item) => item.author.display_name === "成员小林")).toBe(true);
    const notices = PostPage.parse(
      await (await call(member, "GET", `/events/${eventId}/posts?kind=announcement`)).json(),
    );
    expect(notices.items.map((item) => item.id)).toEqual([notice.json.id]);
  });

  it("板块设置：默认都开；主办方可以改，只传要改的项", async () => {
    const owned = OwnedEvent.parse(await (await call(owner, "GET", `/events/${eventId}`)).json());
    expect(owned.settings).toEqual({
      plaza: { enabled: true, posting: "members" },
      album: { enabled: true },
    });
    const pub = (await (await call(member, "GET", `/invites/${code}`)).json()) as {
      settings: unknown;
    };
    expect(pub.settings).toEqual(owned.settings);

    const changed = OwnedEvent.parse(
      await (
        await call(owner, "PATCH", `/events/${eventId}`, {
          settings: { plaza: { posting: "organizer" } },
        })
      ).json(),
    );
    expect(changed.settings).toEqual({
      plaza: { enabled: true, posting: "organizer" },
      album: { enabled: true },
    });
    expect(
      (
        await call(member, "PATCH", `/events/${eventId}`, {
          settings: { plaza: { enabled: false } },
        })
      ).status,
    ).toBe(404);
  });

  it("只有主办方能发帖时：成员不能发帖和传图，但能看、评论、点赞", async () => {
    // 上一条已把发帖权限设成 organizer
    expect((await post(member, { body: "我想发" })).status).toBe(403);
    expect((await upload(member)).status).toBe(403);
    expect((await post(owner, { body: "只有我能发的帖" })).status).toBe(201);
    const page = PostPage.parse(
      await (await call(member, "GET", `/events/${eventId}/posts`)).json(),
    );
    const target = page.items.find((item) => item.body === "只有我能发的帖")!;
    expect((await call(member, "POST", `/events/${eventId}/posts/${target.id}/like`)).status).toBe(
      200,
    );
    expect(
      (
        await call(member, "POST", `/events/${eventId}/posts/${target.id}/comments`, {
          body: "收到",
        })
      ).status,
    ).toBe(201);
    await call(owner, "PATCH", `/events/${eventId}`, {
      settings: { plaza: { posting: "members" } },
    });
  });

  it("关掉相册后相册接口没有，广场不受影响；关掉广场后整个板块没有", async () => {
    await call(owner, "PATCH", `/events/${eventId}`, { settings: { album: { enabled: false } } });
    expect((await call(member, "GET", `/events/${eventId}/photos`)).status).toBe(404);
    expect((await call(member, "GET", `/events/${eventId}/posts`)).status).toBe(200);

    await call(owner, "PATCH", `/events/${eventId}`, { settings: { plaza: { enabled: false } } });
    expect((await call(member, "GET", `/events/${eventId}/posts`)).status).toBe(404);
    expect((await post(owner, { body: "关了还想发" })).status).toBe(404);

    // 设置改回来，之前的帖子还在
    await call(owner, "PATCH", `/events/${eventId}`, {
      settings: { plaza: { enabled: true }, album: { enabled: true } },
    });
    const back = PostPage.parse(
      await (await call(member, "GET", `/events/${eventId}/posts`)).json(),
    );
    expect(back.items.length).toBeGreaterThan(0);
  });
});
