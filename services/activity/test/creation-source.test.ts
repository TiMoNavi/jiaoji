import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { eq } from "drizzle-orm";
import { activities } from "../src/db";
import type { CreationSourceInput } from "@jiaoji/schema";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createActivityApi } from "../src/public";
import { activity } from "./fixtures/contest-room";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

async function room() {
  const scene = activity(db);
  const { signups, host, eventId, service, admissions, gate, now } = scene;
  const draftBrief = vi.fn(async (_id: string) => "手绘地图，一起探索老街。");
  const api = createActivityApi(
    db,
    {
      roster: signups.roster,
      async standing(query) {
        const { standing } = await signups.standing(query);
        if (!standing || !query.verify_event || gate.status !== "published")
          return { standing: null };
        const event = {
          id: eventId,
          admission_id: admissions.get(query.user_id)!,
          ended: !!gate.ends_at,
        };
        return { standing: { ...standing, event } };
      },
    },
    service.report,
    { gates: async () => ({ events: [gate] }), draftBrief },
    () => now,
  );
  const group = await service.create(host, eventId, { kind: "team" });
  const board = await service.create(host, eventId, { kind: "board", links: { teams: group.id } });
  const query: CreationSourceInput = {
    user_id: scene.visitor,
    event_id: eventId,
    activity_id: group.id,
    operation: "create_team",
  };
  const read = (input: Partial<CreationSourceInput> = {}) =>
    api.creationSource({ ...query, ...input });
  const project = () => read({ operation: "submit_project", activity_id: board.id });
  return { ...scene, read, project, group, board, draftBrief };
}

it("建队只能取本场公开简介，本人换入场号后原版本失效", async () => {
  const { read, visitor, admissions, board, draftBrief, gate } = await room();
  const first = await read();
  expect(first.event_brief).toContain("手绘地图");
  expect(Object.keys(first).sort()).toEqual(["event_brief", "revision"]);
  admissions.set(visitor, randomUUID());
  expect((await read()).revision).not.toBe(first.revision);
  draftBrief.mockResolvedValue("微信\nbridge_sample");
  expect(await read()).not.toHaveProperty("event_brief");
  await expect(read({ event_id: randomUUID() })).rejects.toMatchObject({ code: "not_found" });
  await expect(read({ activity_id: board.id })).rejects.toMatchObject({ code: "not_found" });
  gate.ends_at = new Date().toISOString();
  await expect(read()).rejects.toMatchObject({ code: "not_found" });
  gate.ends_at = null;
  admissions.delete(visitor);
  await expect(read()).rejects.toMatchObject({ code: "not_found" });
  expect(draftBrief).toHaveBeenCalledTimes(3);
});

it("读取公开简介期间同账号重新入场、建队或关闭板块，不能返回旧资格的资料", async () => {
  const { read, visitor, admissions, action, group, draftBrief } = await room();
  draftBrief.mockImplementationOnce(async () => {
    admissions.set(visitor, randomUUID());
    return "原入场的介绍";
  });
  await expect(read()).rejects.toMatchObject({ code: "not_found" });
  draftBrief.mockImplementationOnce(async () => {
    await action(visitor, group.id, "create", { name: "纸桥", recruiting: "试走" });
    return "建队前的介绍";
  });
  await expect(read()).rejects.toMatchObject({ code: "conflict" });
  const next = await room();
  next.draftBrief.mockImplementationOnce(async () => {
    await next.service.update(next.host, next.eventId, next.group.id, {
      version: next.group.version,
      open: false,
    });
    return "原板块的介绍";
  });
  await expect(next.read()).rejects.toMatchObject({ code: "not_found" });
});

it("按队交件只读取该作品所连的本队文字，退出重入不能沿用旧队", async () => {
  const { read, project, group, action, admissions, visitor, judge, draftBrief } = await room();
  await expect(project()).rejects.toMatchObject({ code: "conflict" });
  await action(judge, group.id, "create", { name: "另一队", recruiting: "另队招募" });
  await action(visitor, group.id, "create", {
    name: "纸桥",
    idea: "搭桥",
    recruiting: "试走",
    progress: "打样",
  });
  await expect(read()).rejects.toMatchObject({ code: "conflict" });
  const source = await project();
  expect(source.linked_team).toBe("纸桥\n搭桥\n试走\n打样");
  expect(JSON.stringify(source)).not.toContain(visitor);
  expect(draftBrief).not.toHaveBeenCalled();
  admissions.set(visitor, randomUUID());
  await expect(project()).rejects.toMatchObject({ code: "conflict" });
});

it("关闭的上游和未到开场、已截止或关闭的投稿实例都不取材，个人投稿不读队伍", async () => {
  const { group, visitor, action, project, service, host, eventId, read, now } = await room();
  await action(visitor, group.id, "create", { name: "纸桥", recruiting: "试走" });
  await service.update(host, eventId, group.id, { version: group.version, open: false });
  await expect(project()).rejects.toMatchObject({ code: "not_found" });
  await expect(read()).rejects.toMatchObject({ code: "not_found" });
  const start = now.getTime() + 10000;
  const config = {
    opens_at: new Date(start).toISOString(),
    closes_at: new Date(start + 60000).toISOString(),
  };
  const personal = await service.create(host, eventId, { kind: "board", config });
  const request = () => read({ activity_id: personal.id, operation: "submit_project" });
  await expect(request()).rejects.toMatchObject({ code: "conflict" });
  now.setTime(start);
  expect(Object.keys(await request())).toEqual(["revision"]);
  now.setTime(start + 60000);
  await expect(request()).rejects.toMatchObject({ code: "conflict" });
  now.setTime(start);
  await service.update(host, eventId, personal.id, { version: personal.version, open: false });
  await expect(request()).rejects.toMatchObject({ code: "not_found" });
});

it("确认建队、修改招募和按队交件前复核原账号及所连队伍，不把核对号写入作品", async () => {
  const { group, board, visitor, judge, action, eventId } = await room();
  const create = { name: "折线", recruiting: "一起试走", expected_user_id: visitor.toUpperCase() };
  const conflict = { code: "conflict" };
  await expect(action(judge, group.id, "create", create)).rejects.toMatchObject(conflict);
  const made = await action(visitor, group.id, "create", create);
  if (made.kind !== "team" || !made.data.my_team_id) throw new Error("没有创建本人的队伍");
  const team_id = made.data.my_team_id;
  await expect(
    action(visitor, group.id, "update", { team_id, name: "改名", expected_user_id: judge }),
  ).rejects.toMatchObject(conflict);
  await action(visitor, group.id, "update", { team_id, name: "改名", expected_user_id: visitor });
  const submit = {
    title: "纸桥",
    summary: "搭桥",
    url: "",
    expected_team_id: team_id.toUpperCase(),
    expected_entry_id: null,
    expected_user_id: visitor,
  };
  await expect(
    action(visitor, board.id, "submit", { ...submit, expected_user_id: judge }),
  ).rejects.toMatchObject(conflict);
  await expect(
    action(visitor, board.id, "submit", { ...submit, expected_team_id: null }),
  ).rejects.toMatchObject(conflict);
  await expect(
    action(visitor, board.id, "submit", { ...submit, expected_team_id: randomUUID() }),
  ).rejects.toMatchObject(conflict);
  await action(visitor, board.id, "submit", submit);
  const records = await db
    .select({ state: activities.state })
    .from(activities)
    .where(eq(activities.eventId, eventId));
  expect(records).toHaveLength(2);
  expect(JSON.stringify(records)).not.toContain("expected_");
});

it("作品新建后原空表单、旧版本、旧入场的编辑均不能覆盖它，旧版无核对号的提交仍可用", async () => {
  const { service, host, eventId, visitor, action, admissions, now } = await room();
  const personal = await service.create(host, eventId, { kind: "board" });
  const submit = (input: unknown) => action(visitor, personal.id, "submit", input);
  const copy = { title: "纸灯", summary: "折叠", url: "" };
  const first = await submit(copy);
  if (first.kind !== "board") throw new Error("未提交作品");
  const saved = first.data.entries[0]!;
  const input = {
    ...copy,
    expected_user_id: visitor.toUpperCase(),
    expected_team_id: null,
    expected_entry_id: saved.id.toUpperCase(),
    expected_updated_at: saved.updated_at,
  };
  const failure = { code: "conflict" };
  await expect(submit({ ...input, expected_entry_id: null })).rejects.toMatchObject(failure);
  now.setTime(now.getTime() + 1000);
  const replaced = await submit({ ...input, summary: "试过了" });
  if (replaced.kind !== "board") throw new Error("未更新作品");
  await expect(submit(input)).rejects.toMatchObject(failure);
  admissions.set(visitor, randomUUID());
  await expect(
    submit({ ...input, expected_updated_at: replaced.data.entries[0]!.updated_at }),
  ).rejects.toMatchObject(failure);
});
