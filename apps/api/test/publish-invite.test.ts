import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { createModelDrafter } from "@jiaoji/event";
import { InviteCode, MyEvents, OwnedEvent, PublicEvent, type EventEdit } from "@jiaoji/schema";
import { createApp, createMemoryObjectStore } from "@jiaoji/server";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createEventModule } from "./support/local/events";

const origin = "https://studio.example";
const eventPath = (id: string) => "/events/" + id;
const invitePath = (code: string) => "/invites/" + code;
const paperBridge: EventEdit = {
  title: "河岸纸桥夜",
  description: "三张纸搭一座能站稳的桥。",
  starts_at: "2027-06-13T17:00:00+08:00",
  ends_at: "2027-06-13T20:00:00+08:00",
  location: "陶岸创意园",
  kind: "casual",
  audience: "喜欢折纸和搭建的邻居",
};
const riverHack: EventEdit = {
  ...paperBridge,
  title: "河岸原型黑客松",
  description: "把河道观察做成原型。",
  kind: "hackathon",
  location: "青苇工坊",
  audience: "熟悉社区服务的伙伴",
};

function setup(db: Db, drafter?: ReturnType<typeof createModelDrafter>) {
  const module = createEventModule(db, async (req) => req.headers.get("X-Person"), origin, {
    clock: () => new Date("2027-06-12T00:00:00Z"),
    objects: createMemoryObjectStore(),
    drafter,
  });
  const { app } = createApp([module.register]);
  return (user: string | null, method: string, path: string, data?: unknown) => {
    const file = data instanceof Uint8Array ? Uint8Array.from(data) : null;
    return app.request(origin + "/api" + path, {
      method,
      headers: {
        origin,
        "Content-Type": file ? "image/jpeg" : "application/json",
        ...(user ? { "X-Person": user } : {}),
      },
      body: file ?? JSON.stringify(data),
    });
  };
}

let memory: Awaited<ReturnType<typeof createTestDb>>;
let call: ReturnType<typeof setup>;
let interrupted: ReturnType<typeof setup>;
beforeAll(async () => {
  memory = await createTestDb();
  const db = memory.db as unknown as Db;
  call = setup(db);
  interrupted = setup(
    db,
    createModelDrafter({
      baseUrl: "https://example.invalid/v1",
      model: "deepseek-flash",
      key: "",
      request: async () => {
        throw new Error("模拟超时");
      },
    }),
  );
}, 60000);
afterAll(async () => memory?.pg.close());

async function owned(result: Response | Promise<Response>, status = 200) {
  const response = await result;
  expect(response.status).toBe(status);
  return OwnedEvent.parse(await response.json());
}

async function withPoster(host: string, edit: EventEdit, color: number) {
  const { id } = await owned(call(host, "POST", "/events", edit), 201);
  const bytes = Uint8Array.of(255, 216, 255, 0, color);
  const draft = await owned(call(host, "POST", eventPath(id) + "/poster", bytes));
  expect(draft).toMatchObject({ id, status: "draft", code: null });
  expect(draft.settings.poster_id).toBeTruthy();
  return { id, bytes, poster: "/poster/" + draft.settings.poster_id };
}

async function photo(path: string, bytes: Uint8Array) {
  const response = await call(null, "GET", path);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(response.headers.get("Content-Type")).toBe("image/jpeg");
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
}

it("P1 不开通起草也能独立填表，发布前只有管理者可预览海报，知道编号也进不来", async () => {
  const owner = randomUUID();
  const stranger = randomUUID();
  const { id, poster, bytes } = await withPoster(owner, paperBridge, 1);
  const path = eventPath(id);
  expect((await call(owner, "GET", path + poster)).status).toBe(200);
  for (const viewer of [null, stranger]) {
    const status = viewer ? 404 : 401;
    expect((await call(viewer, "GET", path)).status).toBe(status);
    expect((await call(viewer, "GET", path + poster)).status).toBe(status);
    expect((await call(viewer, "POST", path + "/publish")).status).toBe(status);
    expect((await call(viewer, "GET", invitePath(id))).status).toBe(404);
  }
  const live = await owned(call(owner, "POST", path + "/publish"));
  const invitation = invitePath(InviteCode.parse(live.code));
  const response = await call(null, "GET", invitation);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  const raw: unknown = await response.json();
  expect(raw).not.toHaveProperty("audience");
  expect(raw).not.toHaveProperty("id");
  expect(raw).not.toHaveProperty("is_owner");
  expect(PublicEvent.parse(raw)).toMatchObject({
    code: live.code,
    viewer: null,
    info: live.info,
    settings: live.settings,
  });
  await photo(invitation + poster, bytes);
});

it("H1 起草服务中断时保留已有草稿，允许手填发布，表单不能代替发布按钮", async () => {
  const owner = randomUUID();
  const draft = await owned(interrupted(owner, "POST", "/events", { title: riverHack.title }), 201);
  const path = eventPath(draft.id);
  const failed = await interrupted(owner, "POST", "/events/ai-draft", { idea: "周末共创原型" });
  expect(failed.status).toBe(502);
  expect(await failed.text()).toContain("直接自己填");
  expect(await owned(interrupted(owner, "GET", path))).toEqual(draft);
  expect((await interrupted(owner, "POST", path + "/publish")).status).toBe(422);
  const edit = { ...riverHack, code: "RVER44", status: "published" };
  const saved = await owned(interrupted(owner, "PATCH", path, edit));
  expect(saved).toMatchObject({
    status: "draft",
    code: null,
    info: { location: riverHack.location },
  });
  const live = await owned(interrupted(owner, "POST", path + "/publish"));
  expect(live).toMatchObject({ status: "published", info: saved.info });
  const list = MyEvents.parse(await (await interrupted(owner, "GET", "/events")).json());
  expect(list.organized).toMatchObject([{ id: draft.id, code: live.code }]);
});

it("两场发布后邀请和海报逐场对应，换码后旧链接失效，不得套用另一场的图片", async () => {
  const owner = randomUUID();
  const first = await withPoster(owner, paperBridge, 2);
  const other = await withPoster(owner, riverHack, 3);
  const publish = (id: string) => owned(call(owner, "POST", eventPath(id) + "/publish"));
  const a = await publish(first.id);
  const b = await publish(other.id);
  const old = invitePath(InviteCode.parse(a.code));
  const second = invitePath(InviteCode.parse(b.code));
  const reset = await owned(call(owner, "POST", eventPath(first.id) + "/code"));
  const current = invitePath(InviteCode.parse(reset.code).toLowerCase());
  expect(reset.code).not.toBe(a.code);
  for (const path of [old, old + first.poster, second + first.poster, current + other.poster]) {
    expect((await call(null, "GET", path)).status).toBe(404);
  }
  for (const [path, live] of [
    [current, reset],
    [second, b],
  ] as const) {
    const result = await call(owner, "GET", path);
    expect(PublicEvent.parse(await result.json())).toMatchObject({
      code: live.code,
      viewer: { event_id: live.id },
      info: live.info,
      settings: live.settings,
    });
  }
  await photo(second + other.poster, other.bytes);
  await photo(current + first.poster, first.bytes);
  const changed = await owned(call(owner, "POST", eventPath(first.id) + "/poster", other.bytes));
  expect((await call(null, "GET", current + first.poster)).status).toBe(404);
  await photo(current + "/poster/" + changed.settings.poster_id, other.bytes);
});

it("匿名访问获取展示所需设置，不返回入口顺序与隐藏名称", async () => {
  const owner = randomUUID(),
    id = randomUUID();
  const entrances = {
    profile: false,
    people: false,
    order: [id],
    widgets: [{ kind: "feedback", id, title: "还没开放的结束问卷", open: false }],
  };
  const created = await owned(
    call(owner, "POST", "/events", { ...paperBridge, settings: { entrances } }),
    201,
  );
  expect(created.settings.entrances).toEqual(entrances);
  const live = await owned(call(owner, "POST", eventPath(created.id) + "/publish"));
  const response = await call(null, "GET", invitePath(InviteCode.parse(live.code)));
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body).toMatchObject({
    settings: { plaza: { enabled: true }, album: { enabled: true } },
    viewer: null,
  });
  expect(body).not.toHaveProperty("settings.entrances");
  expect(JSON.stringify(body)).not.toContain(id);
  expect(JSON.stringify(body)).not.toContain("还没开放的结束问卷");
});
