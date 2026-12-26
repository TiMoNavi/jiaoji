import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createTestDb } from "@jiaoji/db/testing";
import type { Db } from "@jiaoji/db";
import { activities } from "../src/db";
import { createActivityReader } from "../src/read";
import { recruitment, teamRoom } from "./fixtures/team-room";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;

beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());

it("队长能编辑招募缺口。旧客户端改名时保留缺口，明确清空则删除", async () => {
  const room = await teamRoom(db);
  const { leader, guest, act, view } = room;
  const created = await act(leader, "create", {
    ...recruitment,
    gaps: [" 路线设计 ", "路线设计", "定位校准"],
  });
  const team_id = created.my_team_id;
  expect(created.teams[0]).toMatchObject({ ...recruitment, recruitment_open: true, remaining: 2 });
  await act(leader, "update", { team_id, name: "折线地图", recruiting: "地图试走" });
  expect((await view(guest)).teams[0]).toMatchObject({ name: "折线地图", gaps: recruitment.gaps });
  await act(leader, "update", { team_id, gaps: ["路线校准"] });
  expect((await view(guest)).teams[0]?.gaps).toEqual(["路线校准"]);
  await expect(act(guest, "update", { team_id, gaps: [] })).rejects.toMatchObject({
    code: "forbidden",
  });
  await act(leader, "update", { team_id, gaps: [] });
  expect((await view(guest)).teams[0]?.gaps).toEqual([]);
});

it("旧场没有缺口、申请凭证和入场标识时仍然能看、处理申请", async () => {
  const { activityId, leader, designer, view, act } = await teamRoom(db);
  const team_id = randomUUID();
  const old = {
    name: "旧地图",
    recruiting: "缺前端",
    leader,
    members: [leader],
    applicants: { [designer]: "会画图" },
  };
  await db
    .update(activities)
    .set({ state: { teams: { [team_id]: old } } })
    .where(eq(activities.id, activityId));
  const result = await view(leader);
  expect(result.teams[0]).toMatchObject({
    name: "旧地图",
    gaps: [],
    applicants: [{ user_id: designer, note: "会画图" }],
  });
  await act(leader, "accept", { team_id, user_id: designer });
  expect((await view(designer)).my_team_id).toBe(team_id);
});

it("招募缺口拒绝联系方式、空白、超长和超量输入", async () => {
  const { leader, act, create, view } = await teamRoom(db);
  await expect(
    act(leader, "create", { ...recruitment, gaps: ["虚构邮箱 test@example.invalid"] }),
  ).rejects.toMatchObject({ code: "validation_failed" });
  const team_id = await create();
  for (const gaps of [[" "], ["图".repeat(31)], Array(9).fill("画图"), ["微信: abc123"]]) {
    await expect(act(leader, "update", { team_id, gaps })).rejects.toMatchObject({
      code: "validation_failed",
    });
  }
  expect((await view(leader)).teams[0]?.gaps).toEqual(recruitment.gaps);
});

it("撤回与拒绝不占名额，只有队长能处理申请，申请说明不会给其他成员", async () => {
  const { leader, designer, guest, host, create, apply, act, view } = await teamRoom(db);
  const team_id = await create();
  const decision = { team_id, user_id: designer };
  await apply(designer, team_id, "只给队长与主办方");
  expect((await view(leader)).teams[0]?.applicants?.[0]?.note).toBe("只给队长与主办方");
  expect((await view(guest)).teams[0]?.applicants).toBeUndefined();
  await expect(act(host, "accept", decision)).rejects.toMatchObject({ code: "forbidden" });
  await expect(act(guest, "reject", decision)).rejects.toMatchObject({ code: "forbidden" });
  await act(designer, "withdraw", { team_id });
  await expect(act(leader, "accept", decision)).rejects.toMatchObject({ code: "conflict" });
  await apply(designer, team_id);
  const application_id = (await view(leader)).teams[0]?.applicants?.[0]?.application_id;
  await act(leader, "reject", { ...decision, application_id });
  const result = await view(designer);
  expect(result.applied).toEqual([]);
  expect(result.teams[0]?.members).toHaveLength(1);
  expect(result.teams[0]?.remaining).toBe(2);
});

it("并发争最后一席只进一人。满员停招，空出席位后恢复原缺口", async () => {
  const { leader, designer, mapper, guest, create, apply, act, view } = await teamRoom(db, 2);
  const team_id = await create();
  await apply(designer, team_id);
  await apply(mapper, team_id);
  const decisions = [designer, mapper].map((user_id) =>
    act(leader, "accept", { team_id, user_id }),
  );
  const results = await Promise.allSettled(decisions);
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  const full = (await view(guest)).teams[0]!;
  expect(full.members).toHaveLength(2);
  expect(full).toMatchObject({ remaining: 0, recruitment_open: false, gaps: [], recruiting: "" });
  expect((await view(leader)).teams[0]?.gaps).toEqual(recruitment.gaps);
  await expect(apply(guest, team_id)).rejects.toMatchObject({ code: "conflict" });
  await act(full.members[1]!.user_id, "leave", { team_id });
  expect((await view(guest)).teams[0]).toMatchObject({
    remaining: 1,
    recruitment_open: true,
    ...recruitment,
  });
});

it("同一个人并发获两队同意也只进一队，重放成功请求不会重复加入", async () => {
  const { leader, mapper, designer, create, apply, act, view } = await teamRoom(db);
  const first = await create(leader);
  const second = await create(mapper);
  await apply(designer, first);
  await apply(designer, second);
  const requests = [
    { team_id: first, leader },
    { team_id: second, leader: mapper },
  ].map((row) => ({ ...row, id: randomUUID() }));
  const accept = ({ team_id, leader, id }: (typeof requests)[number]) =>
    act(leader, "accept", { team_id, user_id: designer }, id);
  const results = await Promise.allSettled(requests.map(accept));
  const accepted = requests.filter((_, i) => results[i]?.status === "fulfilled");
  expect(accepted).toHaveLength(1);
  await accept(accepted[0]!);
  const seen = await view(designer);
  expect(seen.my_team_id).toBe(accepted[0]!.team_id);
  expect(seen.applied).toEqual([]);
  expect(
    seen.teams.flatMap((team) => team.members).filter((member) => member.user_id === designer),
  ).toHaveLength(1);
});

it("人数上限不能低于现有队伍人数，已经退出活动的成员不占位置", async () => {
  const { leader, designer, mapper, create, apply, act, configure, admissions } = await teamRoom(
    db,
    5,
  );
  const team_id = await create();
  for (const user_id of [designer, mapper]) {
    await apply(user_id, team_id);
    await act(leader, "accept", { team_id, user_id });
  }
  const config = { max_size: 2, closes_at: null };
  await expect(configure({ config })).rejects.toMatchObject({ code: "conflict" });
  admissions.delete(mapper);
  const after = await configure({ config });
  expect(after.teams[0]?.members).toHaveLength(2);
  expect(after.teams[0]?.remaining).toBe(0);
});

it("截止瞬间与关闭板块后都不能继续招募，已组好的队伍仍可查看", async () => {
  const { now, designer, leader, guest, create, view, apply, configure, act } = await teamRoom(db);
  const team_id = await create();
  const closes_at = "2030-06-01T08:00:00Z";
  await configure({ config: { max_size: 4, closes_at } });
  await apply(designer, team_id);
  now.setTime(Date.parse(closes_at));
  expect((await view(guest)).teams[0]).toMatchObject({ gaps: [], recruitment_open: false });
  await expect(act(leader, "accept", { team_id, user_id: designer })).rejects.toMatchObject({
    code: "conflict",
  });
  await expect(apply(guest, team_id)).rejects.toMatchObject({ code: "conflict" });
  await configure({ open: false, config: { max_size: 4, closes_at: null } });
  expect((await view(guest)).teams[0]).toMatchObject({
    name: recruitment.name,
    recruitment_open: false,
  });
  await expect(apply(guest, team_id)).rejects.toMatchObject({ code: "conflict" });
});

it("重新入场不恢复旧申请、旧队员和队长身份，队员可以接任，未组队筛选同步", async () => {
  const room = await teamRoom(db, 4);
  const { eventId, leader, designer, mapper, create, apply, act, view, admissions, signups } = room;
  const team_id = await create();
  await apply(designer, team_id);
  await act(leader, "accept", { team_id, user_id: designer });
  await apply(mapper, team_id);
  admissions.set(leader, randomUUID());
  admissions.set(mapper, randomUUID());
  expect((await view(leader)).my_team_id).toBeNull();
  expect((await view(mapper)).applied).toEqual([]);
  const after = (await view(designer)).teams[0]!;
  expect(after).toMatchObject({ leader_id: designer, applicants: [], remaining: 3 });
  const alone = await createActivityReader(db, signups).pool(eventId, "no_team");
  expect(alone).toContain(leader);
  expect(alone).not.toContain(designer);
  await expect(act(leader, "update", { team_id, gaps: [] })).rejects.toMatchObject({
    code: "forbidden",
  });
  await act(designer, "update", { team_id, gaps: ["新队长招募"] });
});
