import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { Uuid, type ActivityView } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import {
  admin,
  conference,
  drawing,
  endsAt,
  guest,
  outsider,
  owner,
  paper,
  peer,
  staff,
} from "./fixtures/conference";
import { uploadDoubles } from "./fixtures/project-samples";

const missing = { code: "not_found" };
const forbidden = { code: "forbidden" };
const closed = { code: "conflict" };
const proof = { name: "纸桥讲义.txt", size: 6 };
const fetchFile = vi.fn(async () => new Response("样例"));
let memory: Awaited<ReturnType<typeof createTestDb>>;
let scene: ReturnType<typeof conference>;
let files: ReturnType<typeof uploadDoubles>;
let board: ActivityView;

beforeAll(async () => {
  memory = await createTestDb();
}, 60_000);
beforeEach(async () => {
  files = uploadDoubles();
  scene = conference(memory.db as unknown as Db, files);
  board = await scene.schedule();
  vi.stubGlobal("fetch", fetchFile.mockClear());
});
afterEach(() => vi.unstubAllGlobals());
afterAll(async () => memory?.pg.close());

function toggle(on: boolean, user = owner, item_id = drawing.id, request?: string) {
  return scene.act(user, board.id, "handouts", { item_id, on }, request);
}
function slots(view: ActivityView) {
  if (view.kind !== "schedule") throw Error("不是日程");
  return view.data.handouts ?? {};
}
const grant = async () => slots(await toggle(true))[drawing.id]!;
const list = (user = peer) => scene.service.fileList(user, scene.id, board.id);
const start = (entry: string, user = admin) =>
  scene.service.fileStart(user, scene.id, board.id, entry, proof);
const finish = (id: string, user = admin) =>
  scene.service.fileComplete(user, scene.id, board.id, id);
const remove = (id: string, user = owner) => scene.service.fileRemove(user, scene.id, board.id, id);
const link = (id: string, user = peer) => scene.service.fileLink(user, scene.id, board.id, id);
const download = (id: string, user = peer) =>
  scene.service.fileDownload(user, scene.id, board.id, id, AbortSignal.timeout(5000));

async function upload() {
  const slot = await grant();
  const { id } = await start(slot);
  await finish(id);
  return { slot, id };
}

async function setOpen(open: boolean) {
  board = await scene.service.update(owner, scene.id, board.id, { version: board.version, open });
}

it("旧场没有授权，只有本场管理者能明确开启，用户不能提供附件位置", async () => {
  expect(board.data).not.toHaveProperty("handouts");
  await expect(start(drawing.id)).rejects.toMatchObject(missing);
  for (const actor of [guest, staff, peer])
    await expect(toggle(true, actor)).rejects.toMatchObject(forbidden);
  await expect(toggle(true, outsider)).rejects.toMatchObject(missing);
  await expect(toggle(true, owner, randomUUID())).rejects.toMatchObject(missing);
  await expect(
    scene.act(owner, board.id, "handouts", {
      item_id: drawing.id,
      on: true,
      entry_id: randomUUID(),
    }),
  ).rejects.toMatchObject({ code: "validation_failed" });
  const first = await grant();
  expect(Uuid.parse(first)).not.toBe(drawing.id);
  expect(slots(await toggle(true, admin, drawing.id.toUpperCase()))).toEqual({
    [drawing.id]: first,
  });
  expect(await scene.view(peer, board.id)).toMatchObject({
    favorites: [],
    handouts: { [drawing.id]: first },
  });
  expect(await scene.notices()).toEqual([]);
});

it("未收藏的有效成员也能读，移出后不能使用旧下载地址，只有主办方能上传或删除", async () => {
  const { id, slot } = await upload();
  expect(files.reserve.mock.lastCall![0]).toMatchObject({
    scope: board.id,
    slot,
    uploader_id: admin,
    admission_id: scene.admissions.get(admin),
    team_name: null,
    event_id: scene.id,
    deadline: scene.gate.ends_at,
  });
  expect(files.inspect).toHaveBeenCalledOnce();
  expect(files.complete).toHaveBeenCalledOnce();
  expect(await list()).toMatchObject({ files: [{ id, entry_id: slot, removable: false }] });
  expect((await list(owner)).files[0]?.removable).toBe(true);
  expect((await link(id)).url).toBe(
    "/api/events/" + scene.id + "/activities/" + board.id + "/files/" + id + "/download",
  );
  expect(files.link).not.toHaveBeenCalled();
  const response = await download(id);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.text()).toBe("样例");
  for (const actor of [guest, staff, peer]) {
    await expect(start(slot, actor)).rejects.toMatchObject(forbidden);
    await expect(remove(id, actor)).rejects.toMatchObject(forbidden);
    await expect(toggle(false, actor)).rejects.toMatchObject(forbidden);
  }
  scene.members.delete(peer);
  await expect(list()).rejects.toMatchObject(missing);
  await expect(link(id)).rejects.toMatchObject(missing);
  await expect(download(id)).rejects.toMatchObject(missing);
  expect(fetchFile).toHaveBeenCalledOnce();
  expect(files.remove).not.toHaveBeenCalled();
});

it("关闭授权时丢弃旧位置，同一请求重放、重复关闭、重新开通都不恢复旧资料", async () => {
  const request = randomUUID();
  const first = slots(await toggle(true, owner, drawing.id, request))[drawing.id];
  const { id, slot } = await upload();
  expect(first).toBe(slot);
  await toggle(false, admin);
  await toggle(false);
  expect(slots(await toggle(true, owner, drawing.id, request))).toEqual({});
  const next = await grant();
  expect(next).not.toBe(slot);
  expect(await list(owner)).toEqual({ files: [] });
  await expect(start(slot)).rejects.toMatchObject(missing);
  await expect(link(id, owner)).rejects.toMatchObject(missing);
  await expect(download(id)).rejects.toMatchObject(missing);
  await expect(remove(id)).rejects.toMatchObject(missing);
  expect(files.link).not.toHaveBeenCalled();
  expect(files.remove).not.toHaveBeenCalled();
});

it("调整时间地点、顺序和收藏不换位置，不同环节分别授权", async () => {
  const { id, slot } = await upload();
  const another = slots(await toggle(true, admin, paper.id))[paper.id];
  expect(another).not.toBe(slot);
  await scene.favorite(peer, board.id, drawing.id);
  const moved = {
    ...drawing,
    starts_at: "2037-03-20T09:30:00+08:00",
    location: "北厅",
    track: "丙厅",
  };
  const next = await scene.edit(board, [paper, moved]);
  expect(slots(next)).toEqual({ [paper.id]: another, [drawing.id]: slot });
  expect(await scene.view(peer, board.id)).toMatchObject({ favorites: [drawing.id] });
  expect(await scene.notices()).toHaveLength(1);
  await scene.favorite(peer, board.id, drawing.id, false);
  await toggle(false, admin, paper.id);
  expect((await list()).files[0]?.id).toBe(id);
  expect(await scene.view(peer, board.id)).toMatchObject({
    favorites: [],
    handouts: { [drawing.id]: slot },
  });
});

it.each(["报告标题", "讲者", "删除环节"])("%s 变更后再还原也不复活旧链接", async (field) => {
  const { id, slot } = await upload();
  const changed =
    field === "讲者" ? { ...drawing, speaker: "小满" } : { ...drawing, title: "画布与纸张" };
  const edited = await scene.edit(board, field === "删除环节" ? [paper] : [changed, paper]);
  expect(slots(edited)).toEqual({});
  await scene.edit(edited, [drawing, paper]);
  expect(await grant()).not.toBe(slot);
  expect(await list()).toEqual({ files: [] });
  await expect(link(id)).rejects.toMatchObject(missing);
  await expect(download(id, owner)).rejects.toMatchObject(missing);
  expect(files.link).not.toHaveBeenCalled();
});

it("关闭日程期间所有人不能读也不能上传，重新开放仍须原授权", async () => {
  const { id, slot } = await upload();
  await setOpen(false);
  await expect(toggle(true, admin, paper.id)).rejects.toMatchObject(closed);
  expect(await scene.view(peer, board.id)).not.toHaveProperty("handouts");
  expect(await scene.view(owner, board.id)).toHaveProperty("handouts");
  for (const user of [peer, admin, owner]) {
    await expect(list(user)).rejects.toMatchObject(missing);
    await expect(link(id, user)).rejects.toMatchObject(missing);
    await expect(download(id, user)).rejects.toMatchObject(missing);
  }
  await expect(start(slot)).rejects.toMatchObject(missing);
  expect(files.link).not.toHaveBeenCalled();
  await setOpen(true);
  expect((await list()).files[0]?.id).toBe(id);
  await setOpen(false);
  await toggle(false);
  await setOpen(true);
  expect(await list()).toEqual({ files: [] });
});

it("到结束时刻只能回看或撤下，不能新开或上传", async () => {
  const { id, slot } = await upload();
  scene.time.millis = endsAt;
  await expect(toggle(true, owner, paper.id)).rejects.toMatchObject(closed);
  await expect(start(slot, owner)).rejects.toMatchObject(closed);
  expect((await list()).files[0]?.id).toBe(id);
  expect(await (await download(id, guest)).text()).toBe("样例");
  await remove(id, owner);
  expect(files.remove).toHaveBeenCalledExactlyOnceWith({ scope: board.id, id });
  await toggle(false, admin);
  expect(await list()).toEqual({ files: [] });
});

it("内容审核未通过不得完成，重试时撤回授权并重开也不能发布旧票", async () => {
  const slot = await grant();
  const { id } = await start(slot);
  files.inspect.mockRejectedValueOnce(new AppError("unavailable", "审核暂时不可用"));
  await expect(finish(id)).rejects.toMatchObject({ code: "unavailable" });
  expect(files.cancel).not.toHaveBeenCalled();
  files.inspect.mockImplementationOnce(async () => {
    await toggle(false);
    await grant();
    return {};
  });
  await expect(finish(id)).rejects.toMatchObject(missing);
  expect(files.complete).not.toHaveBeenCalled();
  expect(files.cancel).toHaveBeenCalledOnce();
});

it("审核期间活动结束，旧票完成失败且清理私有副本", async () => {
  const { id } = await start(await grant());
  files.inspect.mockImplementationOnce(async () => {
    scene.time.millis = endsAt;
    return {};
  });
  await expect(finish(id)).rejects.toMatchObject(closed);
  expect(files.complete).not.toHaveBeenCalled();
  expect(files.cancel).toHaveBeenCalledOnce();
});

it("活动未发布或已被撤下，不开放授权和下载", async () => {
  const { id, slot } = await upload();
  scene.gates.events = [];
  await expect(toggle(true, owner, paper.id)).rejects.toMatchObject(missing);
  await expect(start(slot, owner)).rejects.toMatchObject(missing);
  await expect(download(id)).rejects.toMatchObject(missing);
  expect(files.link).not.toHaveBeenCalled();
});

it("获取下载响应时讲者撤回授权，不把已经取到的正文交给会众", async () => {
  const { id } = await upload();
  fetchFile.mockImplementationOnce(async () => {
    await toggle(false);
    return new Response("样例");
  });
  await expect(download(id)).rejects.toMatchObject(missing);
  expect(fetchFile).toHaveBeenCalledOnce();
});

it("管理员退出再加入，旧入场身份不能在审核结束后继续发布", async () => {
  const { id } = await start(await grant());
  files.inspect.mockImplementationOnce(async () => {
    scene.admissions.set(admin, randomUUID());
    return {};
  });
  await expect(finish(id)).rejects.toMatchObject(forbidden);
  expect(files.complete).not.toHaveBeenCalled();
  expect(files.cancel).toHaveBeenCalledOnce();
});

it("同编号环节在不同日程分开授权，别的板块和场次不能沿用旧入口", async () => {
  const { id, slot } = await upload();
  const other = await scene.schedule();
  const view = await scene.act(owner, other.id, "handouts", { item_id: drawing.id, on: true });
  expect(slots(view)[drawing.id]).not.toBe(slot);
  await expect(
    scene.service.fileStart(owner, scene.id, other.id, slot, proof),
  ).rejects.toMatchObject(missing);
  await expect(scene.service.fileLink(guest, scene.id, other.id, id)).rejects.toMatchObject(
    missing,
  );
  await expect(scene.service.fileList(guest, randomUUID(), board.id)).rejects.toMatchObject(
    missing,
  );
});

it("正在打开讲义列表时更换讲者，等待中的请求不会显示旧文件名", async () => {
  await upload();
  const original = files.list;
  files.list = async () => {
    const result = await original();
    await scene.edit(board, [{ ...drawing, speaker: "北青" }, paper]);
    return result;
  };
  expect(await list()).toEqual({ files: [] });
});
