import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { eq } from "drizzle-orm";
import { activities } from "../src/db";
import { board as projectBoard, type BoardState } from "../src/board";
import { createActivityReader } from "../src/read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createActivityCards } from "../src/cards";
import { contestRoom } from "./fixtures/contest-room";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

type Room = Awaited<ReturnType<typeof contestRoom>>;
async function accept(room: Room, user = room.judge) {
  const { action, group, groups, makers } = room;
  const team_id = groups[0];
  await action(user, group!, "apply", { team_id, note: "一起画图" });
  await action(makers[0]!, group!, "accept", { team_id, user_id: user });
}
async function home(room: Room) {
  const reader = createActivityCards(
    db,
    room.signups,
    { gates: async () => ({ events: [room.gate] }) },
    { publishedUserIds: async () => ({ ids: [], public_ids: [] }) },
    () => new Date(room.now),
  );
  const { modules } = await reader.home({ event_id: room.eventId, user_id: room.judge });
  return modules.find((item) => item.kind === "contest");
}

it("交件后才入队的人不等队长重交就不能投评本队，旧票和旧分立即从预览与导出中去掉", async () => {
  const room = await contestRoom(db, true);
  const { judge, one, two, score, vote, view, metrics, publish } = room;
  const request = randomUUID();
  await vote(judge, one, true, request);
  await score(judge, one);
  await accept(room);
  const mine = await view(judge);
  expect(mine.entries.find((item) => item.id === one)?.mine).toBe(true);
  expect(mine.my_votes).toEqual([]);
  expect(mine.my_scores).toEqual({});
  expect((await view()).results?.find((item) => item.entry_id === one)).toMatchObject({
    votes: 0,
    judged_by: 0,
    score: null,
    rank: null,
  });
  expect(await metrics()).toContainEqual({ label: "投票人数", value: "0" });
  expect(await home(room)).toMatchObject({ voted: 0, judged: 0, remaining: 1 });
  await expect(vote(judge, one, true, request)).rejects.toMatchObject({ code: "forbidden" });
  await expect(vote(judge, one)).rejects.toMatchObject({ code: "forbidden" });
  await expect(score(judge, one)).rejects.toMatchObject({ code: "forbidden" });
  await vote(judge, two);
  await score(judge, two);
  const published = await publish();
  expect(published.results?.find((item) => item.entry_id === one)).toMatchObject({
    votes: 0,
    judged_by: 0,
  });
  expect(published.results?.find((item) => item.entry_id === two)).toMatchObject({
    votes: 1,
    judged_by: 1,
  });
});

it("只剩本队作品时，主页不给投评动作，关闭招募也不会把本队判成他队", async () => {
  const room = await contestRoom(db, true);
  const { host, group, board, service, eventId, action, ids, one, judge, vote, score } = room;
  await accept(room);
  for (const entry_id of ids.slice(1)) await action(host, board, "remove", { entry_id });
  await service.update(host, eventId, group!, { version: 0, open: false });
  expect(await home(room)).toMatchObject({ actions: ["view"], is_judge: true, remaining: 1 });
  await expect(vote(judge, one)).rejects.toMatchObject({ code: "forbidden" });
  await expect(score(judge, one)).rejects.toMatchObject({ code: "forbidden" });
});

it("曾署名的队员离队后，队长再次提交同一作品也不能让原作者转为评委，署名仍按最后一次提交展示", async () => {
  const room = await contestRoom(db, true);
  const {
    action,
    group,
    groups,
    judge,
    makers,
    one,
    submit,
    score,
    vote,
    view,
    service,
    eventId,
    host,
    board,
  } = room;
  await accept(room);
  expect(await submit(judge, "街巷初版")).toBe(one);
  await action(judge, group!, "leave", { team_id: groups[0] });
  expect(await submit(makers[0]!, "街巷终版")).toBe(one);
  const current = await view(judge);
  expect(current.entries.find((item) => item.id === one)?.mine).toBe(true);
  await expect(score(judge, one)).rejects.toMatchObject({ code: "forbidden" });
  await expect(vote(judge, one)).rejects.toMatchObject({ code: "forbidden" });
  const boards = await service.list(host, eventId);
  const submitted = boards.items.find((item) => item.id === board);
  if (submitted?.kind !== "board") throw Error("未找到作品看板");
  const entry = submitted.data.entries.find((item) => item.id === one);
  expect(entry?.members.map((member) => member.user_id)).toEqual([makers[0]]);
  expect(JSON.stringify(entry)).not.toContain(judge);
  expect(JSON.stringify(current)).not.toContain(judge);
});

it("新一次入场不会恢复未参与交件的旧队员身份、旧票或原评委资格", async () => {
  const room = await contestRoom(db, true);
  const { admissions, judge, one, score, vote, view } = room;
  await score(judge, one);
  await vote(judge, one);
  await accept(room);
  admissions.delete(judge);
  await expect(vote(judge, one)).rejects.toMatchObject({ code: "not_found" });
  admissions.set(judge, randomUUID());
  const data = await view(judge);
  expect(data.entries.find((item) => item.id === one)?.mine).toBe(false);
  expect(data.my_votes).toEqual([]);
  expect(data.my_scores).toEqual({});
  expect(data.is_judge).toBe(false);
  await vote(judge, one);
  await expect(score(judge, one)).rejects.toMatchObject({ code: "forbidden" });
});

it("个人赛不会因为同场另有组队而拦住同队成员，作者本人仍不能投自己的作品", async () => {
  const room = await contestRoom(db);
  const { host, service, eventId, makers, judge, one, vote, action, score } = room;
  const group = await service.create(host, eventId, { kind: "team" });
  const made = await action(makers[0]!, group.id, "create", { name: "手绘队", recruiting: "" });
  if (made.kind !== "team") throw Error("未找到队伍");
  await accept({ ...room, group: group.id, groups: [made.data.my_team_id!] });
  await vote(judge, one);
  await score(judge, one);
  await expect(vote(makers[0]!, one)).rejects.toMatchObject({ code: "forbidden" });
});

it("公布后再入队不重算已公布的成绩与投票人数", async () => {
  const room = await contestRoom(db, true);
  const { judge, one, score, vote, publish, metrics, view } = room;
  await score(judge, one);
  await vote(judge, one);
  const before = await publish();
  await accept(room);
  expect((await view()).results).toEqual(before.results);
  expect(await metrics()).toContainEqual({ label: "投票人数", value: "1" });
});

it("历史作者换队不能投原作或新队，公开署名和推荐资料不新增成员，注销清除内部旧署名", async () => {
  const room = await contestRoom(db, true);
  const {
    judge,
    one,
    two,
    action,
    group,
    groups,
    makers,
    board,
    submit,
    vote,
    view,
    eventId,
    signups,
  } = room;
  await accept(room);
  await submit(makers[0]!, "初版");
  await action(judge, group!, "leave", { team_id: groups[0] });
  await submit(makers[0]!, "第二版");
  await submit(makers[0]!, "定稿");
  await action(judge, group!, "apply", { team_id: groups[1], note: "帮忙演示" });
  await action(makers[1]!, group!, "accept", { team_id: groups[1], user_id: judge });
  const mine = (await view(judge)).entries.filter((item) => item.mine).map((item) => item.id);
  expect(mine.sort()).toEqual([one, two].sort());
  await expect(vote(judge, one)).rejects.toMatchObject({ code: "forbidden" });
  await expect(vote(judge, two)).rejects.toMatchObject({ code: "forbidden" });
  const shared = await createActivityReader(db, signups).projects(eventId);
  expect(JSON.stringify(shared)).not.toContain(judge);
  const [row] = await db.select().from(activities).where(eq(activities.id, board));
  const stored = row!.state as BoardState;
  expect(JSON.stringify(stored)).toContain(judge);
  expect(JSON.stringify(projectBoard.forget(stored, judge))).not.toContain(judge);
});

it("申请入队尚未被接纳时仍可投评，正式加入后重试相同评分不能借用旧回执", async () => {
  const room = await contestRoom(db, true);
  const { group, groups, judge, action, makers, id, one, design, demo, vote } = room;
  const team_id = groups[0];
  await action(judge, group!, "apply", { team_id, note: "一起改稿" });
  const request = randomUUID();
  const input = { entry_id: one, scores: { [design]: 6, [demo]: 4 } };
  await action(judge, id, "score", input, request);
  await vote(judge, one);
  await action(makers[0]!, group!, "accept", { team_id, user_id: judge });
  await expect(action(judge, id, "score", input, request)).rejects.toMatchObject({
    code: "forbidden",
  });
});
