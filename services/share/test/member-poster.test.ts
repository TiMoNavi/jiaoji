import { randomUUID } from "node:crypto";
import { createApp, createMemoryObjectStore, AppError } from "@jiaoji/server";
import { posterKey } from "@jiaoji/schema";
import { expect, it, vi } from "vitest";
import { createShareModule } from "../src";

const source = { userId: randomUUID(), eventId: randomUUID() };
const poster = randomUUID();
const path = `/api/events/${source.eventId}/poster/${poster}`;
const image = { bytes: Uint8Array.of(7, 3, 2), contentType: "image/png" };
const denied = () => new AppError("not_found", "活动不存在");

async function fixture() {
  const objects = createMemoryObjectStore();
  await objects.put(posterKey(source.eventId, poster), image.bytes, image.contentType);
  const events = {
    readPoster: vi.fn(async () => ({ poster_id: poster })),
    invite: vi.fn(),
    poster: vi.fn().mockRejectedValue(denied()),
    setPoster: vi.fn().mockRejectedValue(denied()),
  };
  const authenticate = async (request: Request) => request.headers.get("x-visitor");
  const share = createShareModule(authenticate, "http://localhost", {
    events,
    objects,
    signups: { counts: vi.fn(), membership: vi.fn() },
  });
  const app = createApp([share.register]).app;
  const read = () => app.request(path, { headers: { "x-visitor": source.userId } });
  return { objects, events, app, read, service: share.service };
}

it("已入场成员能打开本场当前海报，浏览器不缓存。未登录不读图", async () => {
  const { app, events, read } = await fixture();
  expect((await app.request(path)).status).toBe(401);
  expect(events.readPoster).not.toHaveBeenCalled();
  const response = await read();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(response.headers.get("content-type")).toBe(image.contentType);
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(image.bytes);
  expect(events.readPoster).toHaveBeenCalledTimes(2);
  expect(events.readPoster).toHaveBeenCalledWith({
    user_id: source.userId,
    event_id: source.eventId,
  });
  expect(events.poster).not.toHaveBeenCalled();
});

it("旧图即使仍有文件也不会读取，成员的读权限不放开上传或删除", async () => {
  const { objects, events, service } = await fixture();
  const get = vi.spyOn(objects, "get");
  const put = vi.spyOn(objects, "put");
  events.readPoster.mockResolvedValueOnce({ poster_id: randomUUID() });
  await expect(service.poster(poster, source)).rejects.toMatchObject({ code: "not_found" });
  expect(get).not.toHaveBeenCalled();
  await expect(service.replacePoster(source.userId, source.eventId, image)).rejects.toThrow(
    "活动不存在",
  );
  await expect(service.replacePoster(source.userId, source.eventId)).rejects.toThrow("活动不存在");
  expect(put).not.toHaveBeenCalled();
  expect(events.setPoster).toHaveBeenCalledTimes(1);
  expect(objects.keys()).toEqual([posterKey(source.eventId, poster)]);
});

it.each(["成员被移出", "主办方换图"])("读取存储途中%s，不能返回旧图", async (reason) => {
  const { events, objects, read } = await fixture();
  vi.spyOn(objects, "get").mockImplementationOnce(async () => {
    if (reason === "成员被移出") events.readPoster.mockRejectedValueOnce(denied());
    else events.readPoster.mockResolvedValueOnce({ poster_id: randomUUID() });
    return image;
  });
  const response = await read();
  expect(response.status).toBe(404);
  expect(response.headers.get("content-type")).not.toBe(image.contentType);
  expect(events.readPoster).toHaveBeenCalledTimes(2);
});

it.each(["码过期", "切到别场", "主办方换图"])(
  "读取邀请海报途中%s，不能返回旧图",
  async (reason) => {
    const { events, objects, service } = await fixture();
    const current = { id: source.eventId, settings: { poster_id: poster } };
    events.invite.mockResolvedValue({ invite: current });
    vi.spyOn(objects, "get").mockImplementationOnce(async () => {
      if (reason === "码过期") events.invite.mockResolvedValue({ invite: null });
      else if (reason === "切到别场")
        events.invite.mockResolvedValue({ invite: { ...current, id: randomUUID() } });
      else
        events.invite.mockResolvedValue({
          invite: { ...current, settings: { poster_id: randomUUID() } },
        });
      return image;
    });
    await expect(service.poster(poster, { code: "sample" })).rejects.toMatchObject({
      code: "not_found",
    });
    expect(events.invite).toHaveBeenCalledTimes(2);
  },
);
