import { randomUUID } from "node:crypto";
import { createContactApi } from "@jiaoji/contact/public";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { users } from "@jiaoji/identity/db";
import { createFeedbackService } from "@jiaoji/match/feedback/service";
import { createRosterApi } from "@jiaoji/roster/public";
import { EventReport } from "@jiaoji/schema";
import { createApp } from "@jiaoji/server";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createReports, type ReportSources } from "../src/reports";
import { createActivityApi, createActivityModule } from "./support/local/activity";
import { createEventApi, createEventModule, localSignups } from "./support/local/events";
import { createIdentityApi } from "./support/local/identity";
import { createProfileApi } from "./support/local/profile";

const origin = "https://paper-workshop.test";
const owner = randomUUID();
const admin = randomUUID();
const guest = randomUUID();
const waiting = randomUUID();
const applicant = randomUUID();
const authenticate = async (request: Request) => request.headers.get("X-Test-User");
let memory: Awaited<ReturnType<typeof createTestDb>>;
let feedbackStore: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;

beforeAll(async () => {
  memory = await createTestDb();
  // 反馈事务内会核对活动侧的名单和签到，按两组独立数据库运行。
  feedbackStore = await createTestDb();
  db = memory.db as unknown as Db;
  await db.insert(users).values([
    { id: owner, displayName: "纸桥主办" },
    { id: admin, displayName: "云舟" },
    { id: guest, displayName: "蓝桨" },
    { id: waiting, displayName: "白帆" },
    { id: applicant, displayName: "青石" },
  ]);
}, 60_000);
afterAll(async () => {
  await feedbackStore?.pg.close();
  await memory?.pg.close();
});

async function workshop() {
  const { service } = createEventModule(db, authenticate, origin);
  const draft = await service.create(owner, {
    title: "虚构纸桥工坊",
    location: "纸艺厅",
    untimed: true,
    capacity: 2,
    join_policy: "approval",
  });
  const { id, code } = await service.publish(owner, draft.id);
  for (const person of [admin, guest, waiting, applicant]) await service.join(person, code!);
  for (const person of [admin, guest, waiting])
    await service.setMember(owner, id, person, "approve");
  await service.setDuties(owner, id, admin, ["admin"]);
  const boards = createActivityModule(db, authenticate, origin).service;
  const checkin = await boards.create(owner, id, { kind: "checkin", config: { item_id: null } });
  await boards.act(owner, id, checkin.id, {
    action: "mark",
    input: { user_id: guest, present: true },
    request_id: randomUUID(),
  });
  return { id, cancel: () => service.cancel(owner, id, { confirm: true }) };
}

function reports(id: string) {
  const signups = localSignups(db);
  const events = createEventApi(db);
  const identity = createIdentityApi(db);
  const activities = createActivityApi(db, signups);
  const profiles = createProfileApi(db);
  const contacts = createContactApi(db, randomUUID(), { events, signups, identity });
  const feedback = createFeedbackService(feedbackStore.db as unknown as Db, {
    events,
    identity,
    signups,
    activities,
    profiles,
    contact: contacts,
  });
  const sources: ReportSources = {
    signups,
    identity,
    rosters: createRosterApi(db, { events, signups }),
    activities,
    profiles,
    contacts,
    match: { feedbackSummary: ({ user_id, event_id }) => feedback.summary(user_id, event_id) },
  };
  const { app } = createApp([createReports(authenticate, origin, sources).register]);
  const get = (user: string, table?: string) => {
    const path = "/api/reports/events/" + id;
    return app.request(path + (table ? "/export?table=" + encodeURIComponent(table) : ""), {
      headers: { "X-Test-User": user },
    });
  };
  return { get, sources };
}

it("取消后报名汇总、两种名单和签到仍可由创建者核对，候补单列且没有入场时间", async () => {
  const { id, cancel } = await workshop();
  const { get } = reports(id);
  expect((await get(admin, "报名表")).status).toBe(200);
  await cancel();
  const report = EventReport.parse(await (await get(owner)).json());
  expect(report.sections[0]?.metrics).toEqual([
    { label: "已入场", value: "2" },
    { label: "待审批", value: "1" },
    { label: "候补", value: "1" },
  ]);
  expect(report.sections.map((section) => section.title)).not.toContain("部分统计暂时不可用");
  expect(report.sections).toContainEqual({
    title: "见面与分享反馈",
    metrics: [{ label: "分档人数", value: "少于 5" }],
  });
  const csv = await (await get(owner, "报名表")).text();
  expect(csv).toContain('"白帆","候补","","","",""');
  expect(csv).toContain('"青石","待审批"');
  expect(csv).not.toMatch(/未知|纸桥主办/);
  expect(await (await get(owner, "报名名单")).text()).toContain('"白帆","候补",""');
  const checkin = await (await get(owner, "签到")).text();
  expect(checkin).toMatch(/蓝桨.*已签到/);
  expect(checkin).not.toMatch(/白帆|青石/);
  for (const user of [admin, guest, waiting, applicant]) {
    for (const table of [undefined, "报名表", "报名名单", "签到"]) {
      const denied = await get(user, table);
      expect(denied.status).toBe(404);
      expect(await denied.text()).not.toMatch(/白帆|青石|蓝桨|云舟/);
    }
  }
});

it("管理员发起导出后活动被取消，交付前重新核对并拒绝返回已查到的名单", async () => {
  const { id, cancel } = await workshop();
  const { get, sources } = reports(id);
  const { cards } = sources.identity;
  sources.identity.cards = async (input) => {
    const result = await cards(input);
    await cancel();
    return result;
  };
  const denied = await get(admin, "报名表");
  sources.identity.cards = cards;
  expect(denied.status).toBe(404);
  expect(await denied.text()).not.toContain("白帆");
  expect((await get(admin)).status).toBe(404);
  expect((await get(owner)).status).toBe(200);
});
