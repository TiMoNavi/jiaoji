import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { eq } from "drizzle-orm";
import { beforeAll, afterAll, it, expect } from "vitest";
import { activities, activityActions } from "../src/db";
import { board } from "../src/board";
import {
  projectFixture,
  artist,
  assembleTeam,
  base,
  boardData,
  coder,
  host,
  outsider,
  project,
} from "./fixtures/project-samples";
import { teamRoom, recruitment } from "./fixtures/team-room";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());
const forbidden = { code: "forbidden" };
const conflict = { code: "conflict" };
const invalid = { code: "validation_failed" };

it("团队想法和进展可单独编辑，保留旧表单，只有本人能确认自己的海报署名", async () => {
  const { leader, designer, host, view, act, apply } = await teamRoom(db, 3, "小叶");
  const details = { idea: "搭一座纸桥", progress: "已做好桥面" };
  const result = await act(leader, "create", { ...recruitment, ...details });
  const team_id = result.my_team_id!;
  await act(leader, "update", { team_id, progress: "已试过载重" });
  await act(leader, "update", { team_id, name: "新的队名" });
  await apply(designer, team_id);
  await act(leader, "accept", { team_id, user_id: designer });
  const input = { team_id, consent: true };
  const read = async () => (await view(designer)).teams[0]!;
  expect(await read()).toMatchObject({
    idea: details.idea,
    progress: "已试过载重",
    poster_members: [],
  });
  await expect(act(host, "poster", input)).rejects.toMatchObject(forbidden);
  await expect(
    act(leader, "poster", { ...input, expected_user_id: designer }),
  ).rejects.toMatchObject(forbidden);
  await expect(act(leader, "poster", { ...input, user_id: designer })).rejects.toMatchObject(
    invalid,
  );
  await act(designer, "poster", { ...input, expected_user_id: designer });
  expect((await read()).poster_members?.map((member) => member.user_id)).toEqual([designer]);
  await act(designer, "leave", { team_id });
  expect((await read()).poster_members).toEqual([]);
});

it("发起、改队与项目提交都不能夹带代授权、分工、联系方式或超限字段", async () => {
  const { leader, create, act } = await teamRoom(db);
  const team_id = await create();
  for (const patch of [
    { idea: "a".repeat(201) },
    { progress: "someone@example.invalid" },
    { poster_members: [] },
  ]) {
    await expect(act(leader, "update", { team_id, ...patch })).rejects.toMatchObject(invalid);
  }
  const { submit } = await projectFixture(db);
  for (const patch of [
    { tagline: "长".repeat(81) },
    { progress: "text@example.invalid" },
    { poster_members: [] },
    { contributions: [{ user_id: coder, description: "制作模型" }] },
  ]) {
    await expect(submit(artist, { ...project, ...patch })).rejects.toMatchObject(invalid);
  }
});

async function projectRoom() {
  const site = await projectFixture(db, true);
  const team_id = await assembleTeam(site);
  const detail = { tagline: "看水痕知道水位", progress: "在桥边试过" };
  const submitted = await site.submit(artist, { ...project, ...detail });
  const entry_id = submitted.entries[0]!.id;
  const act = (user: string, name: string, fields: object, request?: string) =>
    site.perform(site.board.id, user, name, { entry_id, ...fields }, request);
  const approve = (consent: boolean, user: string = coder, request?: string) =>
    act(user, "poster", { consent, expected_user_id: user }, request);
  const describe = (description: string, user: string = coder, request?: string) =>
    act(user, "contribution", { description }, request);
  const get = async (role?: "assistant") => {
    const { items } = await site.service.list(host, site.event.id, role);
    return boardData(items.find((item) => item.id === site.board.id)!).entries[0]!;
  };
  return { ...site, team_id, entry_id, act, approve, describe, get, detail };
}

it("署名者自行确认或撤回分工和项目海报授权，重新提交保留本人确认，不交给助手", async () => {
  const { detail, get, submit, approve, describe, act, board: source } = await projectRoom();
  const before = await get();
  expect(before).toMatchObject({ ...detail, poster_members: [], contributions: [] });
  await expect(approve(true, outsider)).rejects.toMatchObject(forbidden);
  await expect(describe("冒领", host)).rejects.toMatchObject(forbidden);
  await expect(
    act(artist, "contribution", { user_id: coder, description: "代写" }),
  ).rejects.toMatchObject(invalid);
  await expect(
    act(artist, "contribution", { expected_user_id: coder, description: "代写" }),
  ).rejects.toMatchObject(forbidden);
  for (const bad of ["长".repeat(121), "fake@example.invalid"])
    await expect(describe(bad)).rejects.toMatchObject(invalid);
  await approve(true);
  await describe("绘制水位图");
  await submit(artist, project);
  expect(await get()).toMatchObject({
    ...detail,
    poster_members: [{ user_id: coder }],
    contributions: [{ user_id: coder, description: "绘制水位图" }],
  });
  expect(await get("assistant")).toMatchObject({ poster_members: [], contributions: [] });
  const receipts = await db
    .select()
    .from(activityActions)
    .where(eq(activityActions.activityId, source.id));
  expect(JSON.stringify(receipts)).not.toContain("绘制水位图");
  await approve(false);
  await describe("");
  expect(await get()).toMatchObject({ poster_members: [], contributions: [] });
});

it("关闭、到期后只能本人撤回，严格核对发布状态和同号重试，重新开放不恢复", async () => {
  const {
    approve,
    describe,
    close,
    service,
    board: source,
    get,
    setTime,
    event,
  } = await projectRoom();
  const request = randomUUID();
  await approve(true, coder, request);
  await describe("设计外壳");
  await close();
  setTime(base + 60000);
  event.ends_at = new Date(base).toISOString();
  await expect(approve(true, coder, request)).rejects.toMatchObject(conflict);
  await expect(approve(false, coder, request)).rejects.toMatchObject(conflict);
  await expect(describe("", outsider)).rejects.toMatchObject(forbidden);
  event.status = "draft";
  await expect(approve(false)).rejects.toMatchObject({ code: "not_found" });
  event.status = "published";
  const undo = randomUUID();
  await approve(false, coder, undo);
  await approve(false, coder, undo);
  await describe("");
  await expect(describe("替换")).rejects.toMatchObject(conflict);
  await service.update(host, event.id, source.id, { version: 1, open: true });
  expect(await get()).toMatchObject({ poster_members: [], contributions: [] });
});

it("重入或注销不带回原授权，原回执不能跨入场使用", async () => {
  const {
    get,
    approve,
    describe,
    team_id,
    teams,
    perform,
    members,
    board: source,
  } = await projectRoom();
  const request = randomUUID();
  await approve(true, coder, request);
  await describe("演示");
  await perform(teams!.id, coder, "poster", { team_id, consent: true });
  const [row] = await db.select().from(activities).where(eq(activities.id, source.id));
  const old = members.get(coder)!;
  const forgotten = board.forget(row!.state as ReturnType<typeof board.initialState>, coder);
  for (const value of [coder, old, "演示"]) expect(JSON.stringify(forgotten)).not.toContain(value);
  members.set(coder, randomUUID());
  expect(await get()).toMatchObject({ poster_members: [], contributions: [] });
  await expect(approve(true, coder, request)).rejects.toMatchObject(forbidden);
  await expect(describe("冒领")).rejects.toMatchObject(forbidden);
  await expect(
    perform(teams!.id, coder, "poster", { team_id, consent: false }),
  ).rejects.toMatchObject(forbidden);
});

it("队伍关闭并超过招募时间后仍可撤回，不能新增授权，已撤回结果可重放", async () => {
  const { create, act, leader, configure, view } = await teamRoom(db);
  const team_id = await create();
  const set = (consent: boolean, id?: string) => act(leader, "poster", { consent, team_id }, id);
  await set(true);
  await configure({ open: false, config: { max_size: 3, closes_at: "2020-01-01T00:00:00Z" } });
  await expect(set(true)).rejects.toMatchObject(conflict);
  const request = randomUUID();
  await set(false, request);
  await set(false, request);
  await configure({ open: true });
  expect((await view(leader)).teams[0]?.poster_members).toEqual([]);
});

it.each(["leave", "remove"])(
  "同场 %s 后重新入队不恢复旧海报授权，原回执只看现状，分工按原交件保留",
  async (operation) => {
    const { perform, team_id, teams, approve, get, describe, submit } = await projectRoom();
    const request = randomUUID();
    const team = teams!.id;
    await approve(true, coder, request);
    await describe("装配底座");
    expect((await get()).poster_members).toHaveLength(1);
    if (operation === "leave") await perform(team, coder, operation, { team_id });
    else await perform(team, artist, operation, { team_id, user_id: coder });
    expect((await get()).poster_members).toEqual([]);
    await expect(approve(true, coder, request)).rejects.toMatchObject(forbidden);
    const application = await perform(team, coder, "apply", { team_id, note: "回来一起做" });
    if (application.kind !== "team") throw Error("缺少队伍");
    const application_id = application.data.teams[0]?.my_application?.id;
    const accepted = await perform(team, artist, "accept", {
      team_id,
      user_id: coder,
      application_id,
    });
    expect(JSON.stringify(accepted)).not.toContain("membership");
    await approve(true, coder, request);
    expect(await get()).toMatchObject({
      poster_members: [],
      contributions: [{ user_id: coder, description: "装配底座" }],
    });
    await submit();
    expect((await get()).poster_members).toEqual([]);
    await approve(true);
    expect((await get()).poster_members?.map((p) => p.user_id)).toEqual([coder]);
    await approve(false);
    expect((await get()).poster_members).toEqual([]);
  },
);

it.each([undefined, "x@example.invalid"])(
  "授权后也不输出不可用昵称或联系方式 %s",
  async (displayName) => {
    const { create, leader, act, view } = await teamRoom(db, 3, displayName);
    const team_id = await create();
    await act(leader, "poster", { team_id, consent: true });
    expect((await view(leader)).teams[0]?.poster_members).toEqual([]);
  },
);
