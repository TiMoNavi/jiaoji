import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import {
  activityContest,
  activityPerson,
  toMcpToolName,
  type ActivityKind,
  type ContestConfig,
} from "@jiaoji/schema";
import { afterAll, beforeAll, expect, it } from "vitest";
import { contest } from "../src/contest";
import { createActivityTools } from "../src/tools";
import { activity } from "./fixtures/contest-room";

let memory: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => {
  memory = await createTestDb();
}, 60_000);
afterAll(async () => memory?.pg.close());

function assistant({ service, eventId, now, host, admissions }: ReturnType<typeof activity>) {
  const event = { id: eventId, ended: false, admission_id: admissions.get(host)! };
  const tools = createActivityTools(
    {
      hosts: async () => {
        throw Error("不应读取主办方资料");
      },
    },
    {
      matchEvent: async () => ({ event_id: null }),
      standing: async () => ({
        standing: { role: "organizer", participant: false, onsite: true, event },
      }),
    },
    service,
    () => now,
  );
  function read(name: string, activitySources: ActivityKind[], input = {}) {
    const target = tools.find((item) => item.definition.name === toMcpToolName(name))!;
    return target.run(
      { userId: host, conversationId: randomUUID(), turn: 1, eventId, activitySources },
      input,
      { emitUi: async () => randomUUID() },
    );
  }
  async function summary(...sources: ActivityKind[]) {
    const result = await read(activityContest.name, ["contest", ...sources]);
    return activityContest.output.parse(result).contests[0]!;
  }
  async function person(id: string, ...sources: ActivityKind[]) {
    const result = await read(activityPerson.name, ["contest", ...sources], { id });
    return activityPerson.output.parse(result);
  }
  return { summary, person };
}

function room() {
  const site = activity(memory.db as unknown as Db, true);
  const { service, host, eventId, action, makers } = site;
  function create(config: Partial<ContestConfig>, links: Record<string, string> = {}) {
    return service.create(host, eventId, {
      kind: "contest",
      config: { ...contest.defaultConfig(), ...config },
      links,
    });
  }
  async function submit(board: string) {
    const view = await action(makers[0]!, board, "submit", {
      title: "沿江步道",
      summary: "东岸设计",
      url: "",
    });
    if (view.kind !== "board") throw Error("没有找到作品");
    return view.data.entries[0]!.id;
  }
  async function board() {
    return service.create(host, eventId, { kind: "board" });
  }
  return { ...site, ...assistant(site), create, submit, board };
}

it("作品赛按助手列表的已核总数回答，关闭授权或作品板块后仅保留比赛预告", async () => {
  const site = room();
  const { host, eventId, visitor, service, action, submit, create, summary, person, makers } = site;
  const board = await site.board();
  const match = await create({ source: "entries", scoring: "audience" }, { entries: board.id });
  expect(await summary("board")).toMatchObject({ entry_count: 0, results: null, open: true });
  const entry_id = await submit(board.id);
  const { items } = await service.list(host, eventId, "assistant");
  expect(items.find((item) => item.id === match.id)?.data).toMatchObject({
    entry_count: 1,
    entries: [],
    results: null,
  });
  await action(visitor, match.id, "vote", { entry_id, on: true });
  expect(await summary("board")).toMatchObject({ entry_count: 1, results: null });
  await action(host, match.id, "publish");
  expect(await summary("board")).toMatchObject({
    entry_count: 1,
    results: [{ title: "沿江步道", rank: 1, votes: 1 }],
  });
  expect((await person(makers[0]!, "board")).results).toMatchObject([{ rank: 1 }]);
  for (const authorized of [false, true]) {
    if (authorized) await service.update(host, eventId, board.id, { version: 0, open: false });
    const sources: ActivityKind[] = authorized ? ["board"] : [];
    const preview = await summary(...sources);
    expect(preview).toMatchObject({ name: match.title, results: null, open: false });
    expect(preview).not.toHaveProperty("entry_count");
    const record = await person(makers[0]!, ...sources);
    expect(record).toMatchObject({ projects: [], results: [] });
    expect(JSON.stringify([preview, record])).not.toMatch(/沿江步道|东岸设计|参赛人/u);
  }
});

it("队伍赛只按关联板块与已公布名次回答，不带入手录比分与其他队伍", async () => {
  const { service, host, eventId, makers, visitor, create, action, summary, person } = room();
  const group = await service.create(host, eventId, { kind: "team" });
  const other = await service.create(host, eventId, { kind: "team" });
  await action(visitor, other.id, "create", { name: "未参赛队", recruiting: "" });
  const team = await action(makers[0]!, group.id, "create", { name: "芦苇", recruiting: "" });
  if (team.kind !== "team") throw Error("没有找到参赛队伍");
  const match = await create({ source: "teams", scoring: "manual" }, { teams: group.id });
  await action(host, match.id, "record", {
    entry_id: team.data.my_team_id,
    scoreline: "62 比 57",
    rank: 1,
  });
  expect(await summary("team")).toMatchObject({ entry_count: 1, results: null });
  await action(host, match.id, "publish");
  const published = await summary("team");
  expect(published).toMatchObject({ entry_count: 1, results: [{ title: "芦苇", rank: 1 }] });
  expect(JSON.stringify(published)).not.toMatch(/62 比 57|未参赛队/u);
  expect((await person(makers[0]!, "team")).results).toMatchObject([{ rank: 1 }]);
  expect((await person(visitor, "team")).results).toEqual([]);
  expect(await summary("board")).not.toHaveProperty("entry_count");
  expect((await summary()).results).toBeNull();
});

it("已公布的手录项与本人作品同号，仍只给人数，不透露名单也不把名次归给本人", async () => {
  const { board, submit, create, host, action, makers, summary, person } = room();
  const entry_id = await submit((await board()).id);
  const match = await create({
    source: "manual",
    scoring: "manual",
    entrants: [{ id: entry_id, title: "郊外小队", by: "手录姓名" }],
  });
  await action(host, match.id, "record", { entry_id, rank: 1 });
  await action(host, match.id, "publish");
  const preview = await summary("board");
  expect(preview).toMatchObject({ entry_count: 1, results: null });
  const record = await person(makers[0]!, "board");
  expect(record).toMatchObject({ projects: [{ title: "沿江步道" }], results: [] });
  expect(JSON.stringify([preview, record])).not.toMatch(/郊外小队|手录姓名/u);
});

it("参与者比赛没有名单权限时保留预告且不报人数，主办方提问也一样", async () => {
  const { create, admissions, gate, summary } = room();
  const match = await create({ source: "members", scoring: "audience" });
  const visible = await summary();
  expect(visible).toMatchObject({ entry_count: admissions.size - 1, results: null });
  expect(JSON.stringify(visible)).not.toContain("参赛人");
  gate.people_visibility = "organizer";
  const hidden = await summary();
  expect(hidden).toMatchObject({ name: match.title, open: false, results: null });
  expect(hidden).not.toHaveProperty("entry_count");
});
