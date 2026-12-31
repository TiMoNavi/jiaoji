import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { afterAll, beforeAll, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { activities } from "../src/db";
import {
  artist,
  assembleTeam,
  base,
  boardData,
  coder,
  host,
  outsider,
  project,
  projectFixture,
} from "./fixtures/project-samples";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());

it("旧作者全都离场后仍锁住提交方式，只有管理者本人能看到锁定提示", async () => {
  const { service, event, members, board, submit } = await projectFixture(db);
  const read = async (user: string, purpose?: "assistant") => {
    const { items } = await service.list(user, event.id, purpose);
    return boardData(items.find((item) => item.id === board.id)!);
  };
  const empty = { by_team: false, entries: [] };
  expect(await read(host)).toEqual(empty);
  const submitted = await submit(artist);
  expect(submitted).not.toHaveProperty("submissions_locked");
  expect(await read(host)).toMatchObject({ submissions_locked: true });
  expect(await read(host, "assistant")).not.toHaveProperty("submissions_locked");
  expect(await read(outsider)).not.toHaveProperty("submissions_locked");
  members.delete(artist);
  expect(await read(host)).toEqual({ ...empty, submissions_locked: true });
  expect(await read(host, "assistant")).toEqual(empty);
  expect(await read(outsider)).toEqual(empty);
  expect(await read(outsider, "assistant")).toEqual(empty);
  const team = await service.create(host, event.id, { kind: "team" });
  await expect(
    service.update(host, event.id, board.id, { version: board.version, links: { teams: team.id } }),
  ).rejects.toMatchObject({ code: "conflict" });
});

it("撤回最后一件作品后恢复可编辑，管理者不再收到锁定标记", async () => {
  const { service, event, board, submit, perform } = await projectFixture(db);
  const { entries } = await submit();
  await perform(board.id, artist, "remove", { entry_id: entries[0]!.id });
  const team = await service.create(host, event.id, { kind: "team" });
  const updated = await service.update(host, event.id, board.id, {
    version: board.version,
    links: { teams: team.id },
  });
  expect(boardData(updated)).toEqual({ entries: [], by_team: true });
});

it("个人交件保留编号，缺口去重可读，重复提交不覆盖；旧客户端修改不丢失缺口", async () => {
  const { submit, service, event } = await projectFixture(db);
  const request = randomUUID();
  const first = await submit(artist, project, request);
  const entry = first.entries[0]!;
  expect(entry).toMatchObject({ mine: true, gaps: ["海报排版", "电路焊接"] });
  const oldClient = { title: "水位观察笔记", summary: project.summary, url: "" };
  const next = await submit(artist, oldClient);
  expect(next.entries).toMatchObject([{ id: entry.id, gaps: entry.gaps, title: oldClient.title }]);
  expect(await submit(artist, project, request)).toEqual(next);
  const second = await submit(coder);
  expect(second.entries).toHaveLength(2);
  expect(second.entries.filter((item) => item.mine)).toHaveLength(1);
  const cleared = await submit(artist, { ...oldClient, gaps: [] });
  expect(cleared.entries.find((item) => item.mine)?.gaps).toEqual([]);
  const report = await service.report(host, event.id);
  expect(report.tables[0]?.columns).toContain("项目缺口");
});

it("早期项目没有缺口字段也能打开，不允许把联系方式或超长字段放进项目缺口", async () => {
  const { board, submit, service, event } = await projectFixture(db);
  const legacy = {
    ...project,
    owner: artist,
    team_id: null,
    team_name: null,
    members: [artist],
    updated_at: new Date(base).toISOString(),
    gaps: undefined,
  };
  await db
    .update(activities)
    .set({ state: { entries: { [randomUUID()]: legacy } } })
    .where(eq(activities.id, board.id));
  const view = await service.list(outsider, event.id);
  expect(boardData(view.items[0]!).entries[0]!.gaps).toEqual([]);
  for (const gaps of [["foo@example.invalid"], [" "], ["木".repeat(31)], Array(9).fill("焊接")]) {
    await expect(submit(artist, { ...project, gaps })).rejects.toMatchObject({
      code: "validation_failed",
    });
  }
});

it("队伍提交必须在队，同队成员同时修改只有一个编号，已有交件不能切成个人", async () => {
  const fixture = await projectFixture(db, true);
  const { board, service, event, submit, perform, teams } = fixture;
  await expect(submit()).rejects.toMatchObject({ code: "conflict" });
  const team_id = await assembleTeam(fixture);
  const [a, b] = await Promise.all([
    submit(artist),
    submit(coder, { ...project, title: "水位尺二版" }),
  ]);
  expect(a.by_team).toBe(true);
  expect(a.entries[0]!.id).toEqual(b.entries[0]!.id);
  expect(b.entries).toHaveLength(1);
  expect(b.entries[0]!.team_id).toBe(team_id);
  await expect(
    service.update(host, event.id, board.id, { version: board.version, links: {} }),
  ).rejects.toMatchObject({ code: "conflict" });
  await perform(teams!.id, coder, "leave", { team_id });
  await expect(submit(coder)).rejects.toMatchObject({ code: "conflict" });
  await expect(
    perform(board.id, coder, "remove", { entry_id: b.entries[0]!.id }),
  ).rejects.toMatchObject({ code: "forbidden" });
});

it("项目截止精确到当前时刻，不能在整点改字、替换附件或自己撤回", async () => {
  const { submit, perform, start, setTime, board } = await projectFixture(db);
  setTime(base + 59999);
  const entry = (await submit()).entries[0]!;
  setTime(base + 60000);
  await expect(submit()).rejects.toMatchObject({ code: "conflict" });
  await expect(perform(board.id, artist, "remove", { entry_id: entry.id })).rejects.toMatchObject({
    code: "conflict",
  });
  await expect(start(entry.id)).rejects.toBeDefined();
  await expect(start(entry.id, host)).rejects.toBeDefined();
});
