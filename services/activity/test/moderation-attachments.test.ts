import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  decision,
  makeProject,
  makeTeam,
  moderationRoom,
  recruitment,
} from "./fixtures/moderation";
import { fileInput, uploadDoubles } from "./fixtures/project-samples";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

async function prepared() {
  const files = uploadDoubles();
  const room = moderationRoom(db, files);
  const team = await makeTeam(room);
  const { input } = await makeProject(room, team.activity_id);
  const { service, id, leader, other, host, admin, reporter } = room;
  const { activity_id: board, target_id: entry } = input;
  const start = (user: string) => service.fileStart(user, id, board, entry, fileInput);
  const ticket = await start(leader);
  const complete = () => service.fileComplete(leader, id, board, ticket.id);
  const list = (user: string) => service.fileList(user, id, board);
  const link = () => service.fileLink(other, id, board, ticket.id);
  const remove = (user: string) => service.fileRemove(user, id, board, ticket.id);
  const download = (path: string) =>
    room.app.request(path, { headers: { "X-Test-Participant": other } });
  const decide = (record: string) => room.decide(admin, record, decision("hide"));
  const report = (target: typeof team) => room.submit(reporter, target);
  const setOpen = (open: boolean, version: number) =>
    service.update(host, id, board, { open, version });
  return {
    room,
    files,
    team,
    input,
    board,
    ticket,
    start,
    complete,
    list,
    link,
    remove,
    download,
    decide,
    report,
    setOpen,
  };
}

it("撤下项目后，之前发出的下载入口、上传入口和本人列表都不再提供文件", async () => {
  const { room, files, input, start, complete, list, link, remove, download, decide, report } =
    await prepared();
  await complete();
  const { url } = await link();
  expect(url).toMatch(/^\/api\/events\/.*\/download$/);
  expect((await list(room.other)).files).toMatchObject([
    { name: fileInput.name, team_name: recruitment.name },
  ]);
  await decide((await report(input)).id);
  for (const user of [room.host, room.leader, room.other]) {
    expect((await list(user)).files).toEqual([]);
    await expect(start(user)).rejects.toMatchObject({ code: "not_found" });
    await expect(remove(user)).rejects.toMatchObject({ code: "not_found" });
  }
  await expect(link()).rejects.toMatchObject({ code: "not_found" });
  expect((await download(url)).status).toBe(404);
  expect(files.link).not.toHaveBeenCalled();
  expect(files.remove).not.toHaveBeenCalled();
  expect(files.reserve).toHaveBeenCalledTimes(1);
});

it("只撤下招募时，已公开项目和旧附件保留，附件不再显示旧队名", async () => {
  const { room, team, files, complete, start, list, link, report, decide } = await prepared();
  await complete();
  const before = await link();
  expect((await list(room.other)).files[0]?.team_name).toBe(recruitment.name);
  await decide((await report(team)).id);
  for (const user of [room.host, room.leader, room.other]) {
    expect((await list(user)).files).toMatchObject([{ name: fileInput.name, team_name: null }]);
  }
  await expect(start(room.leader)).rejects.toMatchObject({ code: "forbidden" });
  expect(await link()).toEqual(before);
  expect(files.link).not.toHaveBeenCalled();
});

it("附件检查期间项目被撤下，完成前复核失败并清理私有副本", async () => {
  const { room, files, input, complete, report, decide, board, ticket } = await prepared();
  const pending = await report(input);
  files.inspect.mockImplementationOnce(async () => {
    await decide(pending.id);
    return {};
  });
  await expect(complete()).rejects.toMatchObject({ code: "not_found" });
  expect(files.complete).not.toHaveBeenCalled();
  expect(files.cancel).toHaveBeenCalledExactlyOnceWith({
    event_id: room.id,
    scope: board,
    id: ticket.id,
    uploader_id: room.leader,
  });
});

it("板块关闭后不能访问旧下载或新报，已有举报仍可处置，重开不恢复撤下内容", async () => {
  const { room, files, input, complete, list, link, download, decide, report, setOpen } =
    await prepared();
  await complete();
  const { url } = await link();
  const pending = await report(input);
  await setOpen(false, 0);
  expect((await download(url)).status).toBe(404);
  await room.send(room.other, "", 404, input);
  await decide(pending.id);
  await setOpen(true, 1);
  expect((await download(url)).status).toBe(404);
  expect((await list(room.other)).files).toEqual([]);
  expect(files.link).not.toHaveBeenCalled();
});
