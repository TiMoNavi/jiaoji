import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { AppError } from "@jiaoji/server";
import { eq } from "drizzle-orm";
import { activities } from "../src/db";
import { afterAll, beforeAll, expect, it } from "vitest";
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

async function started(byTeam = false) {
  const fixture = await projectFixture(db, byTeam);
  const team_id = byTeam ? await assembleTeam(fixture) : null;
  const entry = (await fixture.submit()).entries[0]!;
  const { id } = await fixture.start(entry.id);
  return { ...fixture, id, entry, team_id };
}

it("完成时重新核对人、项目和关闭时间，拒绝跨账号完成和已过期的请求", async () => {
  const { id, complete, files, setTime } = await started();
  await expect(complete(id, coder)).rejects.toMatchObject({ code: "forbidden" });
  setTime(base + 60000);
  await expect(complete(id)).rejects.toBeDefined();
  expect(files.complete).not.toHaveBeenCalled();
  expect(files.inspect).not.toHaveBeenCalled();
});

it("同队可传但离队不再能完成，不把所属队伍交给客户端填写", async () => {
  const { id, entry, files, teams, team_id, perform, start, complete } = await started(true);
  expect(files.reserve.mock.calls[0]![0]).toMatchObject({ team_name: "水纹队" });
  await perform(teams!.id, artist, "leave", { team_id });
  await expect(complete(id)).rejects.toMatchObject({ code: "forbidden" });
  await expect(start(entry.id)).rejects.toMatchObject({ code: "forbidden" });
  await start(entry.id, coder);
  expect(files.complete).not.toHaveBeenCalled();
});

it("扫描中截止不发布，不改变原作品文字；重试时重新核对活动截止时间", async () => {
  const { id, files, complete, setTime, service, event, entry } = await started();
  files.inspect.mockImplementationOnce(async () => {
    setTime(base + 60000);
    return {};
  });
  await expect(complete(id)).rejects.toBeDefined();
  expect(files.complete).not.toHaveBeenCalled();
  const view = boardData((await service.list(outsider, event.id)).items[0]!);
  expect(view.entries[0]).toMatchObject({ id: entry.id, title: project.title, gaps: entry.gaps });
  setTime(base);
  event.ends_at = new Date(base).toISOString();
  await expect(complete(id)).rejects.toMatchObject({ code: "conflict" });
});

it("扫描中撤权、重新入场和撤掉作品都不能沿用旧上传请求", async () => {
  const { id, files, complete, members, perform, board, entry, event } = await started();
  files.inspect.mockImplementationOnce(async () => {
    members.delete(artist);
    return {};
  });
  await expect(complete(id)).rejects.toMatchObject({ code: "not_found" });
  expect(files.cancel).toHaveBeenCalledExactlyOnceWith({
    scope: board.id,
    id,
    event_id: event.id,
    uploader_id: artist,
  });
  members.set(artist, randomUUID());
  await expect(complete(id)).rejects.toMatchObject({ code: "forbidden" });
  await perform(board.id, host, "remove", { entry_id: entry.id });
  await expect(complete(id)).rejects.toMatchObject({ code: "not_found" });
  expect(files.complete).not.toHaveBeenCalled();
});

it("没有可见作品就没有附件入口，移出、关闭和撤下后旧链接不能继续签发", async () => {
  const { id, files, link, list, complete, event, board, members, close } = await started();
  await complete(id);
  expect((await link(id)).url).toBe(
    `/api/events/${event.id}/activities/${board.id}/files/${id}/download`,
  );
  expect(files.link).not.toHaveBeenCalled();
  members.delete(artist);
  expect(await list()).toEqual({ files: [] });
  await expect(link(id)).rejects.toMatchObject({ code: "not_found" });
  members.delete(outsider);
  await expect(link(id)).rejects.toMatchObject({ code: "not_found" });
  await close();
  await expect(link(id, coder)).rejects.toMatchObject({ code: "not_found" });
});

it("扫描暂时失败后保留项目，原作者能重试完成，未就绪时不申请下载地址", async () => {
  const { id, files, complete, entry, event, service } = await started();
  files.inspect.mockRejectedValueOnce(new AppError("unavailable", "检查暂不可用"));
  await expect(complete(id)).rejects.toMatchObject({ code: "unavailable" });
  expect(files.complete).not.toHaveBeenCalled();
  expect(files.cancel).not.toHaveBeenCalled();
  const before = boardData((await service.list(artist, event.id)).items[0]!);
  expect(before.entries[0]).toEqual(entry);
  await complete(id);
  expect(files.complete).toHaveBeenCalledOnce();
});

it("看板关闭后拒绝旧请求和旧下载入口，主办方可以撤下但不能越过截止时间新增", async () => {
  const { id, entry, files, close, list, link, start, complete } = await started();
  await close();
  await expect(complete(id)).rejects.toBeDefined();
  await expect(start(entry.id, host)).rejects.toBeDefined();
  await expect(link(id)).rejects.toMatchObject({ code: "not_found" });
  expect((await list(host)).files[0]!.removable).toBe(true);
  expect(files.complete).not.toHaveBeenCalled();
});

it("新建附件调用失败可重试，上传者和项目始终由服务端决定", async () => {
  const { entry, files, board, event, service } = await started();
  const input = {
    name: "测试.txt",
    size: 6,
    scope: randomUUID(),
    uploader_id: outsider,
    slot: randomUUID(),
    event_id: randomUUID(),
  };
  files.reserve.mockRejectedValueOnce(new AppError("unavailable", "稍后重试"));
  const start = () => service.fileStart(artist, event.id, board.id, entry.id, input);
  await expect(start()).rejects.toThrow("稍后重试");
  await start();
  expect(files.reserve.mock.lastCall![0]).toMatchObject({
    scope: board.id,
    uploader_id: artist,
    slot: entry.id,
    event_id: event.id,
  });
});

it("改名后保留上传时的队名，撤下队名后所有附件也必须同步收起", async () => {
  const { entry, list, board, id, complete } = await started(true);
  await complete(id);
  const replaceName = async (team_name: string | null) => {
    const state = {
      entries: {
        [entry.id]: {
          ...project,
          owner: artist,
          team_id: entry.team_id,
          team_name,
          members: [artist, coder],
          updated_at: entry.updated_at,
        },
      },
    };
    await db.update(activities).set({ state }).where(eq(activities.id, board.id));
  };
  await replaceName("水纹队改名");
  expect((await list()).files[0]!.team_name).toBe("水纹队");
  await replaceName(null);
  expect((await list()).files[0]!.team_name).toBeNull();
});
