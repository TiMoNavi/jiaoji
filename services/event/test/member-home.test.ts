import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, afterAll, expect, it } from "vitest";
import { createTestDb } from "@jiaoji/db/testing";
import type { Db } from "@jiaoji/db";
import { EVENT_INTERNAL } from "@jiaoji/schema";
import { createEventApi } from "../src/public";
import { eventProfiles, events } from "../src/db";
import { buildEventProfile } from "../src/defaults";
import { phaseServer, owner, peer, admin } from "./fixtures/phase-app";
import { legacyDinner, riverStudio, times } from "./fixtures/phase-samples";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let now: string;
let server: ReturnType<typeof phaseServer>;
let api: ReturnType<typeof createEventApi>;
const clock = () => new Date(now);

beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
  server = phaseServer(db, clock);
  api = createEventApi(server.service);
}, 60000);
afterAll(async () => memory?.pg.close());
beforeEach(() => {
  now = times.before;
});

const viewer = (event_id: string, user_id = peer) => ({ event_id, user_id });
const draft = async () => (await server.service.create(owner, riverStudio)).id;
async function published() {
  const id = await draft();
  await server.service.publish(owner, id);
  return id;
}

it("草稿不进成员首页，只有创建者和管理员能读写草稿海报", async () => {
  const id = await draft();
  const poster_id = randomUUID();
  await api.setPoster({ ...viewer(id, admin), poster_id });
  for (const person of [owner, admin, peer]) {
    expect(await api.memberHome(viewer(id, person))).toEqual({ event: null });
  }
  expect(await api.readPoster(viewer(id, owner))).toEqual({ poster_id });
  expect(await api.readPoster(viewer(id, admin))).toEqual({ poster_id });
  await expect(api.readPoster(viewer(id))).rejects.toMatchObject({ code: "not_found" });
});

it("普通成员取到本场最新一张海报且不能写，移除后不返回旧编号", async () => {
  const id = await published();
  const other = await published();
  const old = randomUUID(),
    fresh = randomUUID();
  await api.setPoster({ ...viewer(id, owner), poster_id: old });
  expect(await api.readPoster(viewer(id))).toEqual({ poster_id: old });
  expect(await api.readPoster(viewer(other))).toEqual({ poster_id: null });
  await expect(api.poster(viewer(id))).rejects.toMatchObject({ code: "not_found" });
  await expect(api.setPoster({ ...viewer(id), poster_id: null })).rejects.toMatchObject({
    code: "not_found",
  });
  await api.setPoster({ ...viewer(id, admin), poster_id: fresh });
  expect((await api.memberHome(viewer(id))).event?.settings.poster_id).toBe(fresh);
  expect(await api.readPoster(viewer(id))).toEqual({ poster_id: fresh });
  await api.setPoster({ ...viewer(id, owner), poster_id: null });
  expect(await api.readPoster(viewer(id))).toEqual({ poster_id: null });
  expect((await api.memberHome(viewer(id))).event?.settings.poster_id).toBeUndefined();
});

it.each(["pending", "removed", "left", "other", "none"])(
  "%s 无入场资格时不给成员首页和海报",
  async (state) => {
    const id = await published();
    const service = phaseServer(db, clock, {
      membership: async () => ({
        member:
          state === "none"
            ? null
            : {
                event_id: state === "other" ? randomUUID() : id,
                role: "member",
                duties: ["admin"],
                state: state === "other" ? "active" : state,
                joined_at: null,
              },
      }),
    }).service;
    const userApi = createEventApi(service);
    expect(await userApi.memberHome(viewer(id))).toEqual({ event: null });
    await expect(userApi.readPoster(viewer(id))).rejects.toMatchObject({ code: "not_found" });
  },
);

it("取活动已保存的时段与时区，按时切换，不转发人群、邀请码、镜头或名单", async () => {
  const id = await published();
  const event = (await api.memberHome(viewer(id))).event;
  expect(event).toMatchObject({
    id,
    template_id: "hackathon",
    current_phase: "signup",
    ended: false,
    as_of: times.before,
    time_zone: "Asia/Shanghai",
    info: { location: riverStudio.location },
  });
  expect(EVENT_INTERNAL.memberHome.output.parse({ event })).toEqual({ event });
  for (const key of ["audience", "code", "profile", "people", "members"])
    expect(event).not.toHaveProperty(key);
  expect(JSON.stringify(event)).not.toContain(riverStudio.audience);
  now = times.opens;
  const opened = (await api.memberHome(viewer(id))).event!;
  const plan = await server.service.phases(peer, id);
  expect(opened).toMatchObject({
    current_phase: "team",
    as_of: new Date(now).toISOString(),
    phase_gap: false,
    phase_version: plan.revision,
    next_phase_at: plan.next_at,
    phases: plan.phases,
  });
  expect(opened.phase_version).toBeGreaterThan(event!.phase_version);
});

it("主办方手选回顾不等于结束，恢复自动后实际结束时间优先", async () => {
  const id = await published();
  const initial = (await api.memberHome(viewer(id))).event!;
  const change = (revision: number, phase_id: string | null) =>
    server.call(owner, "POST", id + "/phases/switch", { revision, phase_id });
  expect((await change(initial.phase_version, "after")).status).toBe(200);
  const manual = (await api.memberHome(viewer(id))).event!;
  expect(manual).toMatchObject({ current_phase: "after", ended: false });
  expect((await change(manual.phase_version, null)).status).toBe(200);
  expect((await api.memberHome(viewer(id))).event?.current_phase).toBe("signup");
  now = times.end;
  expect((await api.memberHome(viewer(id))).event).toMatchObject({
    current_phase: "after",
    ended: true,
    next_phase_at: null,
  });
});

it("旧会议保留四个原时段与晚宴，不替换成升级建议", async () => {
  const id = (await server.service.create(owner, { ...riverStudio, kind: "academic" })).id;
  const raw = buildEventProfile({ kind: "academic", audience: "老朋友", capacity: 50, version: 1 });
  const profile = { ...raw, phases: legacyDinner, template_id: undefined, phase_source: undefined };
  await db.update(events).set({ status: "published" }).where(eq(events.id, id));
  await db.insert(eventProfiles).values({ eventId: id, version: 1, profile });
  const result = await api.memberHome(viewer(id));
  expect(result.event?.phases).toEqual(legacyDinner);
  expect(result.event?.current_phase).toBeNull();
  expect(result.event).not.toHaveProperty("upgrade_preview");
});
