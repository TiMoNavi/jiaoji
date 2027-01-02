import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { createMemoryObjectStore } from "@jiaoji/server";
import {
  ContentReport,
  ContentReportPage,
  EventPost,
  type NotificationTarget,
} from "@jiaoji/schema";
import { eraseEventContent } from "../src/public";
import { eventPostReports } from "../src/db";
import { admin, owner, peer, phaseServer } from "./fixtures/phase-app";
import { plazaNotifications } from "./fixtures/plaza";
import { riverStudio, times } from "./fixtures/phase-samples";

const objects = createMemoryObjectStore();
let duringRead: (() => Promise<void>) | undefined;
const reporter = randomUUID();
const outsider = randomUUID();
const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
const clock = () => new Date(times.before);
let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let server: ReturnType<typeof phaseServer>;
let eventId: string;
let manages = true;
let removed = false;

beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
  server = phaseServer(db, clock, {
    objects: {
      ...objects,
      get: async (key) => {
        const result = await objects.get(key);
        await duringRead?.();
        return result;
      },
    },
    membership: async ({ event_id, user_id }) => ({
      member:
        user_id === outsider
          ? null
          : {
              event_id,
              role: user_id === owner ? "organizer" : "member",
              duties: user_id === admin && manages ? ["admin"] : [],
              state: user_id === reporter && removed ? "removed" : "active",
              joined_at: null,
            },
    }),
  });
}, 60000);
afterAll(async () => memory?.pg.close());

async function publish() {
  const event = await server.service.create(owner, riverStudio);
  await server.service.publish(owner, event.id);
  return event.id;
}

beforeEach(async () => {
  manages = true;
  removed = false;
  duringRead = undefined;
  eventId = await publish();
});

const call = (user: string, method: string, path: string, body?: unknown) =>
  server.call(user, method, eventId + path, body);
const submit = (target_id: string) => ({
  request_id: randomUUID(),
  target_id,
  target_kind: "post",
  reason: "advertising",
});
const decision = (action: "hide" | "keep") => ({
  request_id: randomUUID(),
  decision: action,
  version: 1,
});
const reports = "/content-reports";
const detail = (id: string) => reports + "/" + id;
const resolve = (id: string) => detail(id) + "/decision";
const request = (user: string, input: unknown) => call(user, "POST", reports, input);
const image = () => server.plaza.uploadImage(eventId, peer, png, { width: 1, height: 1 });

async function post(user = peer, kind = "post", image_ids: string[] = []) {
  const created = await call(user, "POST", "/posts", { kind, body: "虚构的纸桥创作日", image_ids });
  expect(created.status).toBe(201);
  return EventPost.parse(await created.json());
}

async function report(target: string, user: string = reporter) {
  const response = await request(user, submit(target));
  expect(response.status).toBe(201);
  return ContentReport.parse(await response.json());
}

const notifications = () => plazaNotifications(memory, eventId);

function available(user_id: string, target: NotificationTarget) {
  return server.plaza.notificationAvailable({ ...target, user_id });
}

it("成员发帖、表态与置顶不发公告，管理者公告按实际内容变化递增版本", async () => {
  const plain = await post();
  await call(owner, "PUT", "/posts/" + plain.id + "/pin", { pinned: true });
  await call(owner, "POST", "/posts/" + plain.id + "/like");
  const notice = await post(admin, "announcement");
  const path = "/posts/" + notice.id;
  for (const body of [notice.body, "更新后的虚构公告", "更新后的虚构公告"]) {
    expect((await call(admin, "PATCH", path, { body, image_ids: [] })).status).toBe(200);
  }
  const expected = {
    event_id: eventId,
    kind: "announcement",
    target_id: notice.id,
    recipient_ids: "active",
    occurred_at: clock().toISOString(),
  };
  const messages = await notifications();
  expect(messages).toEqual([
    { ...expected, version: 1 },
    { ...expected, version: 2 },
  ]);
  expect(await available(peer, messages[0]!)).toBe(false);
  expect(await available(peer, messages[1]!)).toBe(true);
  expect(await available(outsider, messages[1]!)).toBe(false);
  await call(owner, "DELETE", path);
  expect(await available(peer, messages[1]!)).toBe(false);
});

it("卸任后不能再编辑本人公告，仍可删除本人发布的内容", async () => {
  const notice = await post(admin, "announcement");
  const path = "/posts/" + notice.id;
  manages = false;
  const view = await call(admin, "GET", path);
  expect(await view.json()).toMatchObject({ can_edit: false, can_delete: true });
  expect((await call(admin, "PATCH", path, { body: "补充", image_ids: [] })).status).toBe(403);
  expect((await call(admin, "DELETE", path)).status).toBe(204);
  expect(await notifications()).toHaveLength(1);
});

it("改成管理者发帖后不能借旧帖上传或挂图，仍能评论和点赞", async () => {
  const original = await post();
  const pending = await image();
  const path = "/posts/" + original.id;
  await call(owner, "PATCH", "", { settings: { plaza: { posting: "organizer" } } });
  const edit = { body: "旧帖加图", image_ids: [pending.id] };
  expect((await call(peer, "PATCH", path, edit)).status).toBe(403);
  expect((await call(peer, "POST", "/posts", edit)).status).toBe(403);
  await expect(image()).rejects.toMatchObject({ code: "forbidden" });
  expect(await (await call(peer, "GET", path)).json()).toMatchObject({
    can_edit: false,
    images: [],
  });
  expect((await call(peer, "POST", path + "/comments", { body: "完成了" })).status).toBe(201);
  expect((await call(peer, "POST", path + "/like")).status).toBe(200);
  expect(await notifications()).toEqual([]);
});

it("提交与复查只允许同场本人或管理者，拒绝伪造角色、跨场和其他服务的目标", async () => {
  const item = await post();
  const input = submit(item.id);
  expect((await request(outsider, input)).status).toBe(403);
  expect((await request(peer, { ...input, reporter_id: owner })).status).toBe(422);
  expect(
    (await request(peer, { ...input, target_kind: "team", activity_id: randomUUID() })).status,
  ).toBe(422);
  const result = ContentReport.parse(await (await request(reporter, input)).json());
  expect(result).toMatchObject({
    status: "pending",
    target_id: item.id,
    reason: input.reason,
    activity_id: null,
  });
  expect(ContentReport.parse(await (await request(reporter, input)).json())).toEqual(result);
  expect((await request(reporter, { ...input, reason: "harassment" })).status).toBe(409);
  expect((await request(reporter, submit(item.id))).status).toBe(409);
  expect((await call(peer, "GET", detail(result.id))).status).toBe(404);
  expect((await call(peer, "GET", reports + "?scope=manage")).status).toBe(403);
  expect((await call(peer, "POST", resolve(result.id), decision("hide"))).status).toBe(403);
  const mine = await call(reporter, "GET", reports);
  expect(ContentReportPage.parse(await mine.json()).items).toEqual([result]);
  const queue = await call(admin, "GET", reports + "?scope=manage");
  expect(ContentReportPage.parse(await queue.json()).items).toEqual([result]);
  const other = await publish();
  expect((await server.call(admin, "GET", other + detail(result.id))).status).toBe(404);
  expect((await server.call(reporter, "POST", other + reports, input)).status).toBe(404);
  expect(await notifications()).toEqual([]);
});

it("管理员保留内容，拒绝旧版本与第二次改判，只给举报本人发一次无正文的通知", async () => {
  const item = await post();
  const result = await report(item.id);
  const path = resolve(result.id);
  const keep = decision("keep");
  expect((await call(admin, "POST", path, { ...keep, version: 2 })).status).toBe(409);
  const resolved = ContentReport.parse(await (await call(admin, "POST", path, keep)).json());
  expect(resolved).toMatchObject({ status: "kept", version: 2 });
  expect(await (await call(admin, "POST", path, keep)).json()).toEqual(resolved);
  expect((await call(owner, "POST", path, decision("hide"))).status).toBe(409);
  expect((await call(peer, "GET", "/posts/" + item.id)).status).toBe(200);
  const messages = await notifications();
  expect(messages).toEqual([
    {
      event_id: eventId,
      kind: "report_result",
      target_id: result.id,
      recipient_ids: [reporter],
      version: 2,
      occurred_at: clock().toISOString(),
    },
  ]);
  expect(await available(reporter, messages[0]!)).toBe(true);
  expect(await available(owner, messages[0]!)).toBe(false);
  removed = true;
  expect((await call(reporter, "GET", detail(result.id))).status).toBe(403);
  expect(await available(reporter, messages[0]!)).toBe(false);
});

it("创建者撤下后，相关待审举报逐人通知，重复决定不重复发，旧帖子和图片全部失效", async () => {
  const { id } = await image();
  const item = await post(peer, "post", [id]);
  const imagePath = "/images/" + id;
  const imageBefore = await call(reporter, "GET", imagePath);
  expect(imageBefore.status).toBe(200);
  expect(imageBefore.headers.get("Cache-Control")).toContain("no-store");
  const first = await report(item.id);
  const second = await report(item.id, admin);
  const hide = decision("hide");
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await call(owner, "POST", resolve(first.id), hide);
    expect(await response.json()).toMatchObject({ id: first.id, status: "hidden", version: 2 });
  }
  const messages = await notifications();
  expect(messages).toHaveLength(2);
  for (const [id, user] of [
    [first.id, reporter],
    [second.id, admin],
  ] as const) {
    const current = await call(user, "GET", detail(id));
    expect(await current.json()).toMatchObject({ status: "hidden", version: 2 });
    expect(messages).toContainEqual({
      event_id: eventId,
      kind: "report_result",
      target_id: id,
      version: 2,
      recipient_ids: [user],
      occurred_at: clock().toISOString(),
    });
  }
  expect((await request(owner, submit(item.id))).status).toBe(404);
  await checkHiddenImages(imagePath);
  await checkHiddenPost(item.id);
});

async function checkHiddenImages(imagePath: string) {
  for (const user of [owner, peer, reporter]) {
    expect((await call(user, "GET", imagePath)).status).toBe(404);
    expect(await (await call(user, "GET", "/photos")).json()).toEqual({ items: [] });
    expect(await (await call(user, "GET", "/posts")).json()).toEqual({
      items: [],
      next_cursor: null,
    });
  }
}

async function checkHiddenPost(id: string) {
  const path = "/posts/" + id;
  expect((await call(peer, "GET", path)).status).toBe(404);
  expect((await call(peer, "PATCH", path, { body: "再编辑", image_ids: [] })).status).toBe(404);
  expect((await call(owner, "PUT", path + "/pin", { pinned: true })).status).toBe(404);
  expect((await call(peer, "POST", path + "/like")).status).toBe(404);
  expect((await call(peer, "GET", path + "/comments")).status).toBe(404);
  expect((await call(peer, "POST", path + "/comments", { body: "跟帖" })).status).toBe(404);
}

it("公告撤下或广场关闭不再打开，处理结果仍由本人查看", async () => {
  const notice = await post(owner, "announcement");
  const reportRow = await report(notice.id);
  await call(admin, "POST", resolve(reportRow.id), decision("hide"));
  const [noticeTarget, resultTarget] = await notifications();
  expect(await available(reporter, noticeTarget!)).toBe(false);
  await call(owner, "PATCH", "", { settings: { plaza: { enabled: false } } });
  expect((await call(peer, "GET", "/photos")).status).toBe(404);
  expect(await available(reporter, resultTarget!)).toBe(true);
  expect((await call(reporter, "GET", detail(reportRow.id))).status).toBe(200);
});

it("处理人或举报人注销后不留本人记录，帖子仍被撤下", async () => {
  const item = await post();
  const result = await report(item.id);
  const hide = await call(admin, "POST", resolve(result.id), decision("hide"));
  expect(hide.status).toBe(200);
  await eraseEventContent(db, null, admin);
  const rows = await db.select().from(eventPostReports).where(eq(eventPostReports.id, result.id));
  expect(rows).toMatchObject([{ decidedBy: null, decisionId: null, status: "hidden" }]);
  expect((await call(reporter, "GET", detail(result.id))).status).toBe(200);
  await eraseEventContent(db, null, reporter);
  expect((await call(owner, "GET", detail(result.id))).status).toBe(404);
  expect((await call(owner, "GET", "/posts/" + item.id)).status).toBe(404);
  expect(await available(reporter, (await notifications())[0]!)).toBe(false);
});

it("并发提交和处置只写一次，撤下后原请求仍能查到自己的结果", async () => {
  const item = await post();
  const input = submit(item.id);
  const [first, second] = await Promise.all([request(reporter, input), request(reporter, input)]);
  const pending = ContentReport.parse(await first.json());
  expect(await second.json()).toEqual(pending);
  const path = resolve(pending.id.toUpperCase());
  const hide = { ...decision("hide"), request_id: randomUUID().toUpperCase() };
  const [one, two] = await Promise.all([
    call(owner, "POST", path, hide),
    call(owner, "POST", path, hide),
  ]);
  const hidden = ContentReport.parse(await one.json());
  expect(hidden).toMatchObject({ status: "hidden" });
  expect(await two.json()).toEqual(hidden);
  const retry = await request(reporter, { ...input, target_id: input.target_id.toUpperCase() });
  expect(await retry.json()).toEqual(hidden);
  expect(await notifications()).toHaveLength(1);
});

it("取图期间撤下帖子或移出成员，不把已取到的图片发送给访问者", async () => {
  const picture = await image();
  const item = await post(peer, "post", [picture.id]);
  const path = "/images/" + picture.id;
  const row = await report(item.id);
  duringRead = async () => {
    removed = true;
  };
  expect((await call(reporter, "GET", path)).status).toBe(403);
  removed = false;
  duringRead = async () => {
    const response = await call(admin, "POST", resolve(row.id), decision("hide"));
    expect(response.status).toBe(200);
  };
  expect((await call(peer, "GET", path)).status).toBe(404);
});

it("同一时刻超过一页的举报不重复、不遗漏，普通成员不能借用管理者专属页码", async () => {
  const item = await post();
  for (let i = 0; i < 51; i++) {
    await server.plaza.reportPost(eventId, randomUUID(), {
      request_id: randomUUID(),
      target_id: item.id,
      target_kind: "post",
      reason: "personal_data",
    });
  }
  const list = reports + "?scope=manage";
  const first = ContentReportPage.parse(await (await call(owner, "GET", list)).json());
  expect(first.items).toHaveLength(50);
  expect(first.next_cursor).toEqual(first.items.at(-1)!.id);
  const second = await call(owner, "GET", list + "&cursor=" + first.next_cursor);
  const last = ContentReportPage.parse(await second.json());
  expect(last.items).toHaveLength(1);
  expect(last.next_cursor).toBeNull();
  expect(new Set([...first.items, ...last.items].map((item) => item.id)).size).toBe(51);
  const personal = await call(peer, "GET", reports + "?cursor=" + first.next_cursor);
  expect(personal.status).toBe(404);
});

it("帖子已主动删除后能处理未结举报，不能将其恢复", async () => {
  const item = await post();
  const row = await report(item.id);
  expect((await call(peer, "DELETE", "/posts/" + item.id)).status).toBe(204);
  expect((await call(admin, "POST", resolve(row.id), decision("keep"))).status).toBe(409);
  expect((await call(admin, "POST", resolve(row.id), decision("hide"))).status).toBe(200);
  const current = await call(reporter, "GET", detail(row.id));
  expect(await current.json()).toMatchObject({ status: "hidden", version: 2 });
  expect(await notifications()).toHaveLength(1);
});
