import { randomUUID } from "node:crypto";
import { createTestDb } from "@jiaoji/db/testing";
import type { Db } from "@jiaoji/db";
import { ACTIVITY_CARD_QUERIES, type ActivityCard } from "@jiaoji/schema";
import { afterAll, beforeAll, it, expect } from "vitest";
import { eq } from "drizzle-orm";
import { activities } from "../src/db";
import type { BoardState } from "../src/board";
import { audienceContest, cardRoom, submitted, at } from "./fixtures/activity-cards";
import { recruitment, project } from "./fixtures/moderation";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

function reference({ kind, activity_id, target_id, source_version }: ActivityCard) {
  return { kind, activity_id, target_id, source_version };
}

it("作品只给出实际连接的已开放入口，作者换轮入场后旧署名不能触发新介绍", async () => {
  const room = cardRoom(db);
  const { team, board, target } = await submitted(room);
  await room.add("team");
  const linked = async () =>
    (await room.reader.home(room.viewer())).modules.find((item) => item.activity_id === board.id);
  expect(await linked()).toMatchObject({ team_activity_id: team.activity_id });
  const [row] = await db.select().from(activities).where(eq(activities.id, board.id));
  const state = row!.state as BoardState;
  const entry = state.entries[target.target_id]!;
  Object.assign(entry, { admissions: { [room.leader]: room.roles.get(room.leader) } });
  await db.update(activities).set({ state }).where(eq(activities.id, board.id));
  const owners = async () =>
    (await room.api.publicationTargets(room.viewer())).targets.map((person) => person.user_id);
  expect(await owners()).toContain(room.leader);
  room.roles.set(room.leader, randomUUID());
  expect(await owners()).not.toContain(room.leader);
  const cards = await room.api.cards({
    ...room.viewer(),
    published: [room.reporter, room.leader].map((user_id) => ({
      user_id,
      admission_id: room.roles.get(user_id)!,
    })),
  });
  expect(
    cards.items.some((item) => item.kind === "project" && item.author_id === room.leader),
  ).toBe(false);
  await room.setOpen(team.activity_id, 0, false);
  expect(JSON.stringify(await linked())).not.toContain(team.activity_id);
});

it("已入场无需画像就能看普通入口，发现卡和本队找人均复验发布状态", async () => {
  const room = cardRoom(db);
  const { context } = await submitted(room);
  const { reader, viewer, leader, published } = room;
  published.delete(leader);
  expect((await reader.home(viewer(leader))).modules).toHaveLength(2);
  expect(room.publishedUserIds).not.toHaveBeenCalled();
  await expect(reader.cards(viewer(leader))).rejects.toMatchObject({ code: "forbidden" });
  await expect(reader.teamContext(context())).rejects.toMatchObject({ code: "forbidden" });
  published.add(leader);
  expect((await reader.teamContext(context())).team.gaps).toEqual(recruitment.gaps);
  room.publishedUserIds.mockRejectedValueOnce(new Error("模拟发布服务故障"));
  await expect(reader.cards(viewer(leader))).rejects.toThrow("模拟发布服务故障");
  await expect(room.api.cards(viewer(leader))).rejects.toMatchObject({ code: "forbidden" });
  expect((await reader.home(viewer(leader))).modules).toHaveLength(2);
});

it("只核本人和当前开放项目作者的入场，用户或作者重新入场后不能沿用旧结果", async () => {
  const room = cardRoom(db);
  const { api, roles, reporter, leader } = room;
  const { board, context } = await submitted(room);
  const input = room.viewer();
  const self = { user_id: reporter, admission_id: roles.get(reporter)! };
  const author = { user_id: leader, admission_id: roles.get(leader)! };
  const { targets: published } = await api.publicationTargets(input);
  expect(published).toEqual([self, author]);
  const load = () => api.cards({ ...input, published });
  const owner = async () => (await load()).items.find((row) => row.kind === "project")?.author_id;
  expect(await owner()).toBe(leader);
  roles.set(leader, randomUUID());
  expect(await owner()).toBeNull();
  await expect(api.teamContext({ ...context(), published })).rejects.toMatchObject({
    code: "not_found",
  });
  room.gate.people_visibility = "organizer";
  expect(await api.publicationTargets(input)).toEqual({ targets: [self] });
  room.gate.people_visibility = "members";
  await room.setOpen(board.id, board.version, false);
  expect(await api.publicationTargets(input)).toEqual({ targets: [self] });
  roles.set(reporter, randomUUID());
  await expect(load()).rejects.toMatchObject({ code: "not_found" });
});

it("队伍和项目只给可见内容与依据，不复制名单、申请、文件地址或投票明细", async () => {
  const room = cardRoom(db);
  const { team, target } = await submitted(room);
  await room.act(room.other, team.activity_id, "apply", {
    team_id: team.target_id,
    note: "仅队长可读的说明",
  });
  const result = ACTIVITY_CARD_QUERIES.cards.output.parse(await room.reader.cards(room.viewer()));
  expect(result.event_id).toBe(room.id);
  expect(result.items).toHaveLength(2);
  expect(result.items).toContainEqual(
    expect.objectContaining({
      kind: "team",
      target_id: team.target_id,
      title: recruitment.name,
      gaps: recruitment.gaps,
      remaining: 4,
      actions: ["view", "apply"],
    }),
  );
  expect(result.items).toContainEqual(
    expect.objectContaining({
      kind: "project",
      target_id: target.target_id,
      title: project.title,
      gaps: ["环境设计"],
      author_id: room.leader,
      placements: [],
      actions: ["view"],
    }),
  );
  await checkPublicFields(room, result);
});

async function checkPublicFields(room: ReturnType<typeof cardRoom>, result: unknown) {
  const manager = await room.reader.cards(room.viewer(room.host));
  for (const value of [
    "仅队长可读的说明",
    room.other,
    project.url,
    "applicants",
    "members",
    "scores",
    "votes",
  ])
    expect(JSON.stringify([result, manager])).not.toContain(value);
}

it("比赛公布前不给名次，公布后只附在对应项目，关闭比赛清除标注", async () => {
  const room = cardRoom(db);
  const { board } = await submitted(room);
  const contest = await room.add(
    "contest",
    { ...audienceContest, scoring: "combined", judges: [room.staff] },
    { entries: board.id },
  );
  const before = await room.reader.cards(room.viewer());
  expect(before.items.find((item) => item.kind === "project")?.placements).toEqual([]);
  await room.act(room.host, contest.id, "publish");
  const current = await room.reader.cards(room.viewer());
  expect(current.items.find((item) => item.kind === "project")?.placements).toMatchObject([
    { contest_id: contest.id, rank: null },
  ]);
  await room.setOpen(contest.id, 0, false);
  expect(
    (await room.reader.cards(room.viewer())).items.find((item) => item.kind === "project")
      ?.placements,
  ).toEqual([]);
});

it("修改内容即使时间未变也要作废旧依据，撤下招募只保留项目，撤下作品后不再给卡", async () => {
  const room = cardRoom(db);
  const { team, target } = await submitted(room);
  const { reader, viewer } = room;
  const items = (await reader.cards(viewer())).items;
  const references = items.map(reference);
  expect(
    (await reader.cards({ ...viewer(), references: [...references, ...references] })).items,
  ).toEqual(items);
  await room.act(room.leader, team.activity_id, "update", {
    team_id: team.target_id,
    gaps: ["场景建模"],
  });
  expect((await reader.cards({ ...viewer(), references })).items.map((row) => row.kind)).toEqual([
    "project",
  ]);
  await room.hide(team);
  expect((await reader.cards({ ...viewer(), references })).items).toEqual([]);
  expect((await reader.cards(viewer())).items).toMatchObject([
    { kind: "project", team_name: null },
  ]);
  await room.hide(target);
  expect((await reader.cards(viewer())).items).toEqual([]);
});

it("本队有缺口才可找人，队员可看、非队员和主办方不可借身份查看，满员立即关闭", async () => {
  const room = cardRoom(db);
  const { team, context } = await submitted(room);
  const { leader, admin, other, reader, viewer } = room;
  const { activity_id: board, target_id: team_id } = team;
  const before = await reader.teamContext(context());
  await expect(reader.teamContext(context(admin))).rejects.toMatchObject({ code: "forbidden" });
  await room.act(leader, board, "update", { team_id, gaps: [] });
  await expect(reader.teamContext(context())).rejects.toMatchObject({ code: "conflict" });
  await room.act(leader, board, "update", { team_id, gaps: ["交互"] });
  await expect(
    reader.teamContext({ ...context(), source_version: before.team.source_version }),
  ).rejects.toMatchObject({ code: "conflict" });
  await room.act(other, board, "apply", { team_id, note: "负责交互" });
  const applied = await reader.cards(viewer(other));
  expect(applied.items.find((item) => item.kind === "team")?.actions).not.toContain("apply");
  await room.act(leader, board, "accept", { team_id, user_id: other });
  expect((await reader.teamContext(context(other))).team.gaps).toEqual(["交互"]);
  await room.configure(board, 0, { max_size: 2, closes_at: null });
  await expect(reader.teamContext(context(other))).rejects.toMatchObject({ code: "conflict" });
  expect((await reader.cards(viewer())).items.some((item) => item.kind === "team")).toBe(false);
});

it("关闭、重开、跨场和本场资格变更后旧引用不能继续提供操作", async () => {
  const room = cardRoom(db);
  const { team, context } = await submitted(room);
  const { reader, viewer, leader } = room;
  const references = (await reader.cards(viewer())).items.map(reference);
  await room.setOpen(team.activity_id, 0, false);
  await expect(reader.teamContext(context())).rejects.toMatchObject({ code: "conflict" });
  expect((await reader.cards(viewer())).items.map((item) => item.kind)).toEqual(["project"]);
  await room.setOpen(team.activity_id, 1, true);
  expect((await reader.cards({ ...viewer(), references })).items.map((item) => item.kind)).toEqual([
    "project",
  ]);
  const foreign = cardRoom(db);
  await expect(
    foreign.reader.teamContext({ ...context(), ...foreign.viewer() }),
  ).rejects.toMatchObject({ code: "not_found" });
  room.roles.set(leader, randomUUID());
  await expect(reader.teamContext(context())).rejects.toMatchObject({ code: "not_found" });
  room.roles.delete(leader);
  await expect(reader.cards(viewer(leader))).rejects.toMatchObject({ code: "not_found" });
  await expect(reader.home(viewer(leader))).rejects.toMatchObject({ code: "not_found" });
  expect((await reader.cards(viewer())).items).toEqual([]);
});

it("取发布状态期间撤下、关闭或换入场资格时，不回传旧卡", async () => {
  const room = cardRoom(db);
  const { team, target } = await submitted(room);
  const { reader, viewer } = room;
  room.publishedUserIds.mockImplementationOnce(async ({ ids }) => {
    await room.hide(target);
    await room.setOpen(team.activity_id, 0, false);
    return { ids, public_ids: [] };
  });
  expect((await reader.cards(viewer())).items).toEqual([]);
  room.publishedUserIds.mockImplementationOnce(async ({ ids }) => {
    room.roles.set(room.reporter, randomUUID());
    return { ids, public_ids: [] };
  });
  await expect(reader.cards(viewer())).rejects.toMatchObject({ code: "not_found" });
});

it("已撤回画像的作者、关闭成员可见性和已结束的活动都不给出新联系方向", async () => {
  const room = cardRoom(db);
  await submitted(room);
  room.published.delete(room.leader);
  const current = async () =>
    (await room.reader.cards(room.viewer())).items.find((item) => item.kind === "project");
  expect((await current())?.author_id).toBeNull();
  room.published.add(room.leader);
  room.gate.people_visibility = "organizer";
  expect((await current())?.author_id).toBeNull();
  room.gate.people_visibility = "members";
  room.gate.ends_at = at(room, 0);
  expect((await room.reader.cards(room.viewer())).items).toMatchObject([
    { kind: "project", gaps: [], author_id: null, actions: ["view"] },
  ]);
  room.gates.length = 0;
  await expect(room.reader.cards(room.viewer())).rejects.toMatchObject({ code: "not_found" });
  await expect(room.reader.home(room.viewer())).rejects.toMatchObject({ code: "not_found" });
});

it("关闭找人后普通队伍仍可使用，推荐卡、作者查询、队友搜索和助手均读本场开关", async () => {
  const room = cardRoom(db);
  const { context } = await submitted(room);
  const leader = room.viewer(room.leader);
  const published = [{ user_id: room.leader, admission_id: room.roles.get(room.leader)! }];
  const input = { ...leader, published };
  room.gate.entrances = { profile: false };
  await expect(room.api.teamContext({ ...context(), published })).resolves.toHaveProperty("team");
  room.gate.entrances = { people: false };
  const status = await room.reader.home(leader);
  expect(status.modules.find((item) => item.kind === "team")).toMatchObject({
    joined: true,
    can_find_teammates: false,
  });
  await expect(room.api.publicationTargets(leader)).rejects.toMatchObject({ code: "forbidden" });
  await expect(room.api.cards(input)).rejects.toMatchObject({ code: "forbidden" });
  await expect(room.api.teamContext({ ...context(), published })).rejects.toMatchObject({
    code: "forbidden",
  });
  await expect(room.api.enabledKinds({ event_id: room.id })).resolves.toMatchObject({
    entrances: { people: false },
  });
  room.gateLookup.mockRejectedValueOnce(new Error("临时不可用"));
  await expect(room.api.enabledKinds({ event_id: room.id })).rejects.toThrow();
  room.gateLookup.mockResolvedValueOnce({ events: [{ ...room.gate, id: randomUUID() }] });
  await expect(room.api.enabledKinds({ event_id: room.id })).rejects.toMatchObject({
    code: "unavailable",
  });
});

it("取推荐卡期间被关闭的入口不再交付旧卡片", async () => {
  const room = cardRoom(db);
  const published = [{ user_id: room.reporter, admission_id: room.roles.get(room.reporter)! }];
  room.gateLookup.mockResolvedValueOnce({ events: [{ ...room.gate }] });
  room.gate.entrances = { people: false };
  await expect(room.api.cards({ ...room.viewer(), published })).rejects.toMatchObject({
    code: "forbidden",
  });
});
