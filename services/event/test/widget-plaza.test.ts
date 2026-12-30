import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { createMemoryObjectStore } from "@jiaoji/server";
import { ContentReport, EventPost, originalWidgetId, type WidgetInstance } from "@jiaoji/schema";
import * as eventAccess from "../src/service/access";
import { removeInstancePosts } from "../src/plaza/create";
import { admin, owner, peer, phaseServer } from "./fixtures/phase-app";
import { riverStudio, times } from "./fixtures/phase-samples";

const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
const clock = () => new Date(times.before);
let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());

function widgets() {
  const base: WidgetInstance = {
    kind: "plaza",
    id: originalWidgetId("plaza"),
    title: "原广场",
    open: true,
  };
  const more: WidgetInstance = { ...base, id: randomUUID(), title: "分享区" };
  const album: WidgetInstance = {
    kind: "album",
    id: originalWidgetId("album"),
    title: "原相册",
    open: true,
    source_id: base.id,
  };
  const second: WidgetInstance = {
    ...album,
    id: randomUUID(),
    title: "第二本",
    source_id: more.id,
  };
  return { base, more, album, second };
}
async function setup(onCards?: () => Promise<void> | undefined) {
  const objects = createMemoryObjectStore();
  let onGet: (() => Promise<void>) | undefined;
  const status = async () => ({ created: true, activities: [], issues: [] });
  const server = phaseServer(db, clock, {
    cards: async () => {
      await onCards?.();
      return new Map();
    },
    activities: { applyPreset: status, presetStatus: status, copyConfiguration: status },
    objects: {
      ...objects,
      async get(key) {
        const result = await objects.get(key);
        await onGet?.();
        return result;
      },
    },
  });
  const scene = await server.service.create(owner, riverStudio);
  const event = scene.id;
  await server.service.publish(owner, event);
  return {
    server,
    event,
    duringRead: (run: () => Promise<void>) => {
      onGet = run;
    },
  };
}
async function room(onCards?: () => Promise<void> | undefined) {
  const { server, event, duringRead } = await setup(onCards);
  const { base, more, album, second } = widgets();
  const save = async (widgets = [base, more, album, second]) =>
    server.service.update(owner, event, { settings: { entrances: { widgets } } });
  const call = (path: string, method = "GET", data?: unknown, user = peer) =>
    server.call(user, method, event + path, data);
  const upload = (id?: string) =>
    server.plaza.forInstance(id).uploadImage(event, peer, png, { width: 3, height: 3 });
  const create = async (id?: string, kind = "post", images: string[] = [], user = peer) => {
    const added = await call(
      "/posts" + query(id),
      "POST",
      { body: "虚构的纸桥活动", kind, image_ids: images },
      user,
    );
    expect(added.status).toBe(201);
    return EventPost.parse(await added.json());
  };
  return {
    call,
    create,
    event,
    save,
    base,
    more,
    album,
    second,
    server,
    upload,
    duringRead,
  };
}
const query = (id?: string) => (id ? "?instance_id=" + id : "");

it("旧记录只留在原件，列表、评论、发帖权限和操作都按编号核对", async () => {
  const { base, more, save, call, create } = await room();
  const old = await create();
  await save();
  const suffix = query(more.id);
  const post = await create(more.id);
  expect(await (await call("/posts")).json()).toMatchObject({ items: [{ id: old.id }] });
  expect(await (await call("/posts" + suffix)).json()).toMatchObject({ items: [{ id: post.id }] });
  for (const bad of [suffix + "&instance_id=" + base.id, "?instance_id=", "?instance_id=bad"])
    expect((await call("/posts" + bad)).status).toBe(400);
  expect((await call("/posts" + query(randomUUID()))).status).toBe(404);
  const item = "/posts/" + post.id;
  expect((await call(item)).status).toBe(404);
  expect((await call(item + "/comments", "POST", { body: "真好" })).status).toBe(404);
  expect((await call(item + "/like", "POST")).status).toBe(404);
  expect((await call(item + "/pin", "PUT", { pinned: true }, admin)).status).toBe(404);
  expect((await call(item, "DELETE")).status).toBe(404);
  more.posting = "organizer";
  await save();
  expect((await call("/posts" + suffix, "POST", { body: "未获准" })).status).toBe(403);
  expect((await call(item + "/comments" + suffix, "POST", { body: "观察" })).status).toBe(201);
  expect((await call(item + "/like" + suffix, "POST")).status).toBe(200);
  expect((await call(item + suffix, "GET", undefined, randomUUID())).status).toBe(403);
  await create(base.id);
  await save([more]);
  expect((await call("/posts")).status).toBe(404);
  expect((await call("/posts" + suffix)).status).toBe(200);
});

it("图片绑定上传处，禁止跨广场挂图，相册只看指定来源已公开的图片", async () => {
  const { more, second, call, create, upload, save, duringRead } = await room();
  const old = await upload();
  await create(undefined, "post", [old.id]);
  await save();
  const photo = await upload(more.id);
  const path = "/images/" + photo.id;
  const via = query(second.id) + "&via_album=1";
  expect((await call(path)).status).toBe(404);
  expect((await call(path + query(more.id))).status).toBe(200);
  expect((await call(path + via)).status).toBe(404);
  expect((await call("/posts", "POST", { body: "跨区", image_ids: [photo.id] })).status).toBe(422);
  const post = await create(more.id, "post", [photo.id]);
  expect((await call("/posts/" + post.id + via)).status).toBe(200);
  expect((await call("/posts/" + post.id + "/like" + via, "POST")).status).toBe(200);
  expect(await (await call("/photos")).json()).toMatchObject({ items: [{ id: old.id }] });
  expect(await (await call("/photos" + query(second.id))).json()).toMatchObject({
    items: [{ id: photo.id }],
  });
  expect((await call(path + via)).status).toBe(200);
  duringRead(async () => {
    more.open = false;
    await save();
  });
  expect((await call(path + via)).status).toBe(404);
  expect((await call("/posts/" + post.id + via)).status).toBe(404);
  expect((await call("/photos" + query(second.id))).status).toBe(404);
  expect((await call("/posts" + query(more.id))).status).toBe(404);
  expect((await call("/photos")).status).toBe(200);
});

it("读原帖期间相册换源，即使新广场已开也不能返回旧广场正文和图片", async () => {
  const reading: { change?: () => Promise<void> } = {};
  const { save, base, more, second, call, create, upload } = await room(() => reading.change?.());
  await save();
  const image = await upload(more.id);
  const post = await create(more.id, "post", [image.id]);
  const path = "/posts/" + post.id + query(second.id) + "&via_album=1";
  expect((await call(path)).status).toBe(200);
  reading.change = async () => {
    more.open = false;
    second.source_id = base.id;
    await save();
  };
  const result = await call(path);
  expect(result.status).toBe(404);
  const reply = await result.text();
  expect(reply).not.toContain(post.body);
  expect(reply).not.toContain(image.id);
  expect((await call("/photos" + query(second.id))).status).toBe(200);
});

it("举报和决定不能越过所属实例，关闭后仍允许本人跟进已有举报", async () => {
  const { more, call, create, save } = await room();
  await save();
  const item = await create(more.id);
  const suffix = query(more.id);
  const path = "/content-reports";
  const input = {
    target_id: item.id,
    target_kind: "post",
    request_id: randomUUID(),
    reason: "advertising",
  };
  expect((await call(path, "POST", input, owner)).status).toBe(404);
  const res = await call(path + suffix, "POST", input, owner);
  expect(res.status).toBe(201);
  const row = ContentReport.parse(await res.json());
  expect(row).toMatchObject({ target_id: item.id, instance_id: more.id });
  expect(await (await call(path + "?scope=manage", "GET", undefined, admin)).json()).toMatchObject({
    items: [],
  });
  expect(
    await (await call(path + suffix + "&scope=manage", "GET", undefined, admin)).json(),
  ).toMatchObject({ items: [row] });
  const check = path + "/" + row.id;
  const data = { request_id: randomUUID(), decision: "hide", version: 1 };
  expect((await call(check + "/decision", "POST", data, admin)).status).toBe(404);
  more.open = false;
  await save();
  expect((await call(check + suffix, "GET", undefined, owner)).status).toBe(200);
  expect((await call(check + "/decision" + suffix, "POST", data, admin)).status).toBe(200);
  more.open = true;
  await save();
  expect((await call("/posts/" + item.id + suffix)).status).toBe(404);
});

it("管理者等待场次锁时被撤职，不能核查旧举报或撤下原帖", async () => {
  const { event, call, create } = await room();
  const post = await create();
  const input = {
    target_id: post.id,
    target_kind: "post",
    request_id: randomUUID(),
    reason: "advertising",
  };
  const path = "/content-reports";
  const row = ContentReport.parse(await (await call(path, "POST", input, owner)).json());
  let manager = true;
  const { call: decide } = phaseServer(db, clock, {
    membership: async ({ event_id }) => ({
      member: {
        event_id,
        role: "member",
        state: "active",
        joined_at: null,
        duties: manager ? ["admin"] : [],
      },
    }),
  });
  const lock = eventAccess.lockedRow;
  const spy = vi.spyOn(eventAccess, "lockedRow").mockImplementationOnce(async (tx, id) => {
    const current = await lock(tx, id);
    manager = false;
    return current;
  });
  try {
    const data = { request_id: randomUUID(), decision: "hide", version: 1 };
    const result = await decide(admin, "POST", event + path + "/" + row.id + "/decision", data);
    expect(spy).toHaveBeenCalledWith(expect.anything(), event);
    expect(result.status).toBe(403);
  } finally {
    spy.mockRestore();
  }
  expect((await call("/posts/" + post.id)).status).toBe(200);
  expect(await (await call(path + "/" + row.id, "GET", undefined, owner)).json()).toEqual(row);
});

it("公告权限看原实例；清理仅删除指定场的指定广场及其待发图片", async () => {
  const { event, more, server, create, save, upload, call } = await room();
  const elsewhere = await room();
  await elsewhere.create();
  const original = await create();
  await save();
  const img = await upload(more.id);
  const item = await create(more.id, "announcement", [], owner);
  const target = {
    event_id: event,
    kind: "announcement",
    user_id: peer,
    target_id: item.id,
    version: 1,
  } as const;
  expect(await server.plaza.notificationAvailable(target)).toBe(true);
  expect(await server.plaza.notificationTarget(target)).toEqual({
    available: true,
    instance_id: more.id,
  });
  more.open = false;
  await save();
  expect(await server.plaza.notificationAvailable(target)).toBe(false);
  expect(await server.plaza.notificationTarget(target)).toEqual({ available: false });
  const keys = await db.transaction((tx) => removeInstancePosts(tx, event, more.id));
  expect(keys).toHaveLength(1);
  expect(keys[0]).toContain(img.id);
  expect(await db.transaction((tx) => removeInstancePosts(tx, event, more.id))).toEqual([]);
  expect(await (await call("/posts")).json()).toMatchObject({ items: [{ id: original.id }] });
  expect((await elsewhere.server.plaza.posts(elsewhere.event, peer)).items).toHaveLength(1);
});

it("未带实例的邀请页只给原入口开关，不带其他频道的名称或编号", async () => {
  const { base, more, second, save, server, event } = await room();
  const { code } = await server.service.get(owner, event);
  base.posting = "organizer";
  more.posting = "members";
  await save();
  const read = async () => (await server.service.invite(code!))?.settings;
  expect(await read()).toEqual({
    plaza: { enabled: true, posting: "organizer" },
    album: { enabled: true },
  });
  await save([more, second]);
  const current = await read();
  expect(current?.plaza.enabled).toBe(false);
  expect(current?.album.enabled).toBe(false);
  expect(current).not.toHaveProperty("entrances");
  expect(JSON.stringify(current)).not.toContain(more.id);
});

it("读取举报列表和详情期间失去管理权时，不返回别人的举报", async () => {
  const { event, call, create } = await room();
  const post = await create();
  const input = {
    target_id: post.id,
    target_kind: "post",
    request_id: randomUUID(),
    reason: "advertising",
  };
  const path = "/content-reports";
  const row = ContentReport.parse(await (await call(path, "POST", input, owner)).json());
  for (const [suffix, status] of [
    ["?scope=manage", 403],
    ["/" + row.id, 404],
  ] as const) {
    let count = 0;
    const server = phaseServer(db, clock, {
      membership: async ({ event_id }) => ({
        member: {
          event_id,
          role: "member",
          state: "active",
          joined_at: null,
          duties: ++count === 1 ? ["admin"] : [],
        },
      }),
    });
    const response = await server.call(admin, "GET", event + path + suffix);
    expect(response.status).toBe(status);
    expect(await response.text()).not.toContain(post.id);
  }
});
