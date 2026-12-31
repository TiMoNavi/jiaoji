import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { createApp } from "@jiaoji/server";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { feedbackTotals, meetingFeedback, sharingFeedback } from "../src/db";
import type { FeedbackSources } from "../src/feedback/access";
import {
  eraseAccountFeedback,
  purgeExpiredFeedback,
  removeEventFeedback,
} from "../src/feedback/retention";
import { createFeedbackModule } from "../src/feedback/routes";
import { createFeedbackService } from "../src/feedback/service";

const end = Date.parse("2027-02-04T10:00:00Z");
const due = end + 30 * 86400000;
const origin = "https://fiction.invalid";
const published_at = "2027-02-01T09:00:00.000Z";
let database: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  database = await createTestDb();
  db = database.db as unknown as Db;
}, 60_000);
afterAll(async () => {
  await database.pg.close();
});

function fixture() {
  const event: string = randomUUID(),
    owner: string = randomUUID(),
    peer: string = randomUUID();
  const manager: string = randomUUID(),
    organizer: string = randomUUID(),
    stranger: string = randomUUID();
  const grant: string = randomUUID(),
    direct: string = randomUUID();
  const people = [owner, peer, manager, ...Array.from({ length: 7 }, () => String(randomUUID()))];
  const members = new Map<string, string>([organizer, ...people].map((id) => [id, randomUUID()]));
  const state = {
    now: end + 60_000,
    status: "published",
    published: true,
    publicPage: true,
    accepted: true,
    blocked: new Set<string>(),
    checkin: false,
    checked: people,
    attendanceDown: false,
    deleting: false,
  };
  const actors = { owner, peer, manager, organizer, stranger };
  return { event, ...actors, grant, direct, people, members, state };
}
type Fixture = ReturnType<typeof fixture>;

function rosterOf({ manager, organizer, members }: Fixture): FeedbackSources["signups"] {
  return {
    async roster() {
      return {
        members: [...members].map(([id, admission_id]) => ({
          id,
          admission_id,
          role: id === organizer ? ("organizer" as const) : ("member" as const),
        })),
      };
    },
    async standing({ user_id }) {
      const role = [organizer, manager].includes(user_id)
        ? ("organizer" as const)
        : ("member" as const);
      return { standing: members.has(user_id) ? { role } : null };
    },
  };
}

function sourcesOf(sample: Fixture): FeedbackSources {
  const { state, event } = sample;
  return {
    events: {
      async gates({ event_ids }) {
        return {
          events: event_ids.includes(event)
            ? [{ id: event, status: state.status, ends_at: new Date(end).toISOString() }]
            : [],
        };
      },
    },
    signups: rosterOf(sample),
    identity: {
      async cards({ ids }) {
        return {
          cards: ids.map((id) => ({ id, status: state.blocked.has(id) ? "disabled" : "active" })),
        };
      },
      async isDeleting() {
        return { deleting: state.deleting };
      },
    },
    activities: {
      async attendance() {
        if (state.attendanceDown) throw Error("offline");
        return { enabled: state.checkin, user_ids: state.checked };
      },
    },
    ...feedbackSources(sample),
  };
}
function feedbackSources(sample: Fixture): Pick<FeedbackSources, "contact" | "profiles"> {
  const { state, grant, direct, owner, peer, people } = sample;
  return {
    contact: {
      async meetingSource({ user_id, grant_id, event_id }) {
        const participant = [owner, peer].includes(user_id) && [grant, direct].includes(grant_id);
        const accepted =
          state.accepted &&
          event_id === sample.event &&
          (participant || (user_id === grant_id && people.includes(user_id)));
        return { accepted, recommendation_id: accepted && grant_id !== direct ? grant : null };
      },
    },
    profiles: {
      async publishedAt() {
        return {
          at: state.published ? new Date(published_at) : null,
          public_page: state.publicPage,
        };
      },
    },
  };
}
function setup() {
  const sample = fixture(),
    sources = sourcesOf(sample),
    clock = () => new Date(sample.state.now);
  return { ...sample, sources, clock, service: createFeedbackService(db, sources, clock) };
}

it("双方同一介绍可以分别答，未答、没聊、没帮助、有帮助互不替代，改答案不重计", async () => {
  const { service, owner, event, peer, grant, direct } = setup();
  expect(await service.meeting(owner, event, grant)).toEqual({ answer: "unknown" });
  await service.answer(owner, event, grant, { answer: "not_met" });
  expect(await service.meeting(peer, event, grant)).toEqual({ answer: "unknown" });
  await service.answer(peer, event, grant, { answer: "not_helpful" });
  await service.answer(owner, event, grant, { answer: "helpful" });
  await service.answer(owner, event, grant, { answer: "helpful" });
  await service.answer(owner, event, direct, { answer: "helpful" });
  expect(await service.meeting(owner, event, grant)).toEqual({ answer: "helpful" });
  expect(await service.meeting(peer, event, grant)).toEqual({ answer: "not_helpful" });
  const rows = await db.select().from(meetingFeedback).where(eq(meetingFeedback.eventId, event));
  expect(rows).toHaveLength(3);
  expect(rows.filter((row) => row.recommended)).toHaveLength(2);
  expect(rows[0]).not.toHaveProperty("targetId");
  expect(await service.answer(owner, event, grant, { answer: "unknown" })).toEqual({
    answer: "unknown",
  });
});

it("不受理旁人、管理员代答、跨场、停权和已失效的介绍", async () => {
  const { service, state, owner, event, manager, organizer, stranger, grant, members } = setup();
  const write = (actor: string, scope = event) =>
    service.answer(actor, scope, grant, { answer: "helpful" });
  for (const actor of [manager, organizer, stranger]) await expect(write(actor)).rejects.toThrow();
  await expect(write(owner, randomUUID())).rejects.toThrow();
  await write(owner);
  state.accepted = false;
  await expect(service.meeting(owner, event, grant)).rejects.toThrow();
  await expect(write(owner)).rejects.toThrow();
  state.accepted = true;
  state.blocked.add(owner);
  await expect(write(owner)).rejects.toThrow();
  state.blocked.clear();
  members.delete(owner);
  await expect(service.meeting(owner, event, grant)).rejects.toThrow();
  await expect(service.sharing(owner, event)).rejects.toThrow();
});

it("分享意愿自愿，操作要校验当前发布，保存和复制不能冒充确认分享", async () => {
  const { service, state, owner, event, peer, members } = setup();
  const action = (action: "saved" | "copied" | "shared") =>
    service.share(owner, event, { action, published_at });
  const initial = { willingness: "unknown", saved: false, copied: false, shared: false };
  expect(await service.sharing(owner, event)).toEqual(initial);
  state.published = false;
  expect(await service.intention(owner, event, { willingness: "no" })).toEqual({
    ...initial,
    willingness: "no",
  });
  await expect(action("saved")).rejects.toThrow();
  state.published = true;
  state.publicPage = false;
  await expect(action("copied")).rejects.toThrow();
  await expect(
    service.share(owner, event, { action: "saved", published_at: new Date(end).toISOString() }),
  ).rejects.toThrow();
  state.publicPage = true;
  await Promise.all([action("saved"), action("saved"), action("copied")]);
  expect(await service.sharing(owner, event)).toEqual({
    willingness: "no",
    saved: true,
    copied: true,
    shared: false,
  });
  await action("shared");
  expect(await service.intention(owner, event, { willingness: "yes" })).toEqual({
    willingness: "yes",
    saved: true,
    copied: true,
    shared: true,
  });
  expect(await service.sharing(peer, event)).toEqual(initial);
  members.set(owner, randomUUID());
  expect(await service.sharing(owner, event)).toEqual(initial);
});

async function markHalf(sample: ReturnType<typeof setup>) {
  for (const user of sample.people.slice(0, 5)) {
    await sample.service.answer(user, sample.event, user, { answer: "helpful" });
    await sample.service.share(user, sample.event, { action: "saved", published_at });
  }
}

it("复盘只对创建者和管理员开放，兼任者计一次，未开签到才回退成员", async () => {
  const sample = setup();
  const { service, state, people, owner, manager, organizer, event } = sample;
  await markHalf(sample);
  const report = () => service.summary(manager, event);
  await expect(service.summary(owner, event)).rejects.toThrow();
  const result = await report();
  expect(result).toEqual(await service.summary(organizer, event));
  expect(result.sections[0]?.metrics).toContainEqual({ label: "有效成员", value: "10" });
  expect(result.sections[0]?.metrics).toContainEqual({ label: "有帮助比例", value: "50%" });
  expect(JSON.stringify(result)).not.toContain(owner);
  state.checkin = true;
  state.checked = [...people.slice(5), people[5]!, organizer];
  const checked = await report();
  expect(checked.sections[0]?.metrics).toContainEqual({ label: "签到人数", value: "5" });
  expect(checked.sections[0]?.metrics).toContainEqual({ label: "聊过且有帮助", value: "0" });
  state.checked = [];
  expect(JSON.stringify(await report())).not.toContain("%");
  state.attendanceDown = true;
  await expect(report()).rejects.toMatchObject({ code: "unavailable" });
});

it("取消后只给创建者保留签到口径的汇总，原管理员失权，不能再提交或读取个人反馈", async () => {
  const sample = setup();
  const { service, state, event, people, manager, organizer, owner, grant } = sample;
  await markHalf(sample);
  state.checkin = true;
  state.checked = people.slice(0, 5);
  const before = await service.summary(manager, event);
  expect(before.sections[0]?.metrics).toContainEqual({ label: "签到人数", value: "5" });
  state.status = "cancelled";
  expect(await service.summary(organizer, event)).toEqual(before);
  await expect(service.summary(manager, event)).rejects.toMatchObject({ code: "forbidden" });
  await expect(service.meeting(owner, event, grant)).rejects.toMatchObject({ code: "not_found" });
  await expect(service.intention(owner, event, { willingness: "yes" })).rejects.toMatchObject({
    code: "not_found",
  });
  state.status = "draft";
  await expect(service.summary(organizer, event)).rejects.toMatchObject({ code: "not_found" });
});

it("统计签到期间取消，普通管理员不能取回读取中的汇总", async () => {
  const { sources, state, service, manager, event } = setup();
  sources.activities.attendance = async () => {
    state.status = "cancelled";
    return { enabled: true, user_ids: state.checked };
  };
  await expect(service.summary(manager, event)).rejects.toMatchObject({ code: "forbidden" });
});

it.each(["见面", "分享"])("提交%s反馈时取消，写入随事务回滚", async (kind) => {
  const { service, sources, owner, event, grant, state } = setup();
  const cards = sources.identity.cards;
  sources.identity.cards = (input) => {
    state.status = "cancelled";
    return cards(input);
  };
  const meeting = kind === "见面";
  const write = meeting
    ? service.answer(owner, event, grant, { answer: "helpful" })
    : service.intention(owner, event, { willingness: "yes" });
  await expect(write).rejects.toMatchObject({ code: "not_found" });
  const table = meeting ? meetingFeedback : sharingFeedback;
  expect(await db.select().from(table).where(eq(table.eventId, event))).toEqual([]);
});

it("到期先核算再去标识，失败可重试，已冻结的数字不依赖后续签到和名单", async () => {
  const sample = setup();
  const { state, service, event, grant, manager, owner, sources, clock, members } = sample;
  await markHalf(sample);
  const purge = () => purgeExpiredFeedback(db, sources, clock);
  const rows = () => db.select().from(meetingFeedback).where(eq(meetingFeedback.eventId, event));
  state.now = due - 1;
  const before = await service.summary(manager, event);
  expect(await purge()).toBe(0);
  expect(await service.meeting(owner, event, grant)).toEqual({ answer: "unknown" });
  state.now++;
  await expect(service.meeting(owner, event, grant)).rejects.toThrow();
  await expect(service.answer(owner, event, grant, { answer: "helpful" })).rejects.toThrow();
  await expect(service.intention(owner, event, { willingness: "yes" })).rejects.toThrow();
  await expect(service.sharing(owner, event)).rejects.toThrow();
  state.attendanceDown = true;
  await expect(purge()).rejects.toThrow();
  expect(await rows()).toHaveLength(5);
  state.attendanceDown = false;
  const results = await Promise.all([purge(), purge()]);
  expect(results.sort()).toEqual([0, 1]);
  expect(await rows()).toEqual([]);
  expect(await db.select().from(sharingFeedback).where(eq(sharingFeedback.eventId, event))).toEqual(
    [],
  );
  const frozen = await db.select().from(feedbackTotals).where(eq(feedbackTotals.eventId, event));
  expect(frozen).toEqual([{ eventId: event, sections: before.sections }]);
  members.delete(owner);
  state.attendanceDown = true;
  expect(await service.summary(manager, event)).toEqual(before);
  members.delete(manager);
  await expect(service.summary(manager, event)).rejects.toThrow();
  expect(await purge()).toBe(0);
});

it("注销先复查，只删本人的可识别数据；场次删除不影响别场", async () => {
  const { event, service, grant, owner, peer, state, sources } = setup();
  await service.answer(owner, event, grant, { answer: "helpful" });
  await service.answer(peer, event, grant, { answer: "not_helpful" });
  await service.intention(owner, event, { willingness: "no" });
  const erase = () => db.transaction((tx) => eraseAccountFeedback(tx, sources.identity, owner));
  await erase();
  expect(await service.meeting(owner, event, grant)).toEqual({ answer: "helpful" });
  state.deleting = true;
  await erase();
  await erase();
  const rows = () => db.select().from(meetingFeedback).where(eq(meetingFeedback.eventId, event));
  expect(await rows()).toMatchObject([{ userId: peer }]);
  expect(await db.select().from(sharingFeedback).where(eq(sharingFeedback.userId, owner))).toEqual(
    [],
  );
  await db.transaction((tx) => removeEventFeedback(tx, randomUUID()));
  expect(await rows()).toHaveLength(1);
  await db.transaction((tx) => removeEventFeedback(tx, event));
  expect(await rows()).toHaveLength(0);
});

function routes(sample: ReturnType<typeof setup>) {
  const authenticate = async (req: Request) => req.headers.get("Cookie");
  const { app } = createApp([createFeedbackModule(sample.service, authenticate, origin)]);
  return (path: string, body?: unknown, actor = sample.owner, from = origin) =>
    app.request("/api/match/events/" + sample.event + path, {
      method: body === undefined ? "GET" : path.endsWith("/actions") ? "POST" : "PUT",
      headers: { Cookie: actor, Origin: from, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
}

it("路由禁跨站、代答、地址和点击；分享行为只接收完成动作，不收收件人或自填来源", async () => {
  const sample = setup(),
    send = routes(sample);
  const meeting = "/meetings/" + sample.grant,
    sharing = "/sharing/actions";
  const body = { answer: "helpful" },
    save = { action: "saved", published_at };
  expect((await send(meeting, undefined, "")).status).toBe(401);
  expect((await send(meeting, body, sample.owner, "https://elsewhere.invalid")).status).toBe(403);
  expect((await send(meeting, { ...body, user_id: sample.peer })).status).toBe(422);
  expect((await send(meeting, { ...body, recommendation_id: sample.grant })).status).toBe(422);
  expect(await (await send(meeting, body)).json()).toEqual(body);
  const reply = await send(meeting, undefined, sample.peer);
  expect(reply.headers.get("cache-control")).toContain("no-store");
  expect(await reply.json()).toEqual({ answer: "unknown" });
  expect((await send(sharing, { ...save, recipient: sample.owner })).status).toBe(422);
  expect((await send(sharing, { ...save, action: "clicked" })).status).toBe(422);
  expect(await (await send(sharing, save)).json()).toMatchObject({ saved: true, shared: false });
  expect(await (await send("/sharing", { willingness: "yes" })).json()).toMatchObject({
    willingness: "yes",
  });
  expect((await send("/feedback/summary")).status).toBe(403);
  const report = await send("/feedback/summary", undefined, sample.manager);
  expect(await report.json()).toEqual({
    sections: [{ title: "见面与分享反馈", metrics: [{ label: "分档人数", value: "少于 5" }] }],
  });
});

it("签到或账号列表不完整时不把正常反馈冻结成空结果", async () => {
  const sample = setup();
  await markHalf(sample);
  const { state, sources, event, clock } = sample;
  state.now = due;
  sources.identity.cards = async () => ({ cards: [] });
  await expect(purgeExpiredFeedback(db, sources, clock)).rejects.toMatchObject({
    code: "unavailable",
  });
  const totals = await db.select().from(feedbackTotals).where(eq(feedbackTotals.eventId, event));
  const answers = await db.select().from(meetingFeedback).where(eq(meetingFeedback.eventId, event));
  expect(totals).toEqual([]);
  expect(answers).toHaveLength(5);
});
