import { expect, it, vi } from "vitest";
import { createMemoryObjectStore } from "@jiaoji/server";
import { posterKey } from "@jiaoji/schema";
import { createShareService } from "../src/service";

async function fixture() {
  const objects = createMemoryObjectStore();
  const old = posterKey("event", "old");
  const image = { bytes: Uint8Array.of(1, 2, 3), contentType: "image/png" };
  await objects.put(old, image.bytes, image.contentType);
  const events = {
    invite: vi.fn(),
    poster: vi.fn(async () => ({ poster_id: "old" })),
    readPoster: vi.fn(),
    setPoster: vi.fn(),
  };
  const service = createShareService({
    events,
    signups: { counts: vi.fn(), membership: vi.fn() },
    objects,
  });
  return { service, events, objects, image, old };
}

it("活动服务拒绝写入时回收刚上传的图片，保留原海报", async () => {
  const { service, events, objects, image, old } = await fixture();
  events.setPoster.mockRejectedValueOnce(new Error("写入失败"));
  await expect(service.replacePoster("host", "event", image)).rejects.toThrow("写入失败");
  expect(events.poster).toHaveBeenCalledWith({ event_id: "event", user_id: "host" });
  expect(events.setPoster).toHaveBeenCalledOnce();
  expect(objects.keys()).toEqual([old]);
});

it("当前海报更换后，旧邀请图片地址即使还能找到文件也不可再读", async () => {
  const { service, events, image } = await fixture();
  events.invite.mockResolvedValueOnce({ invite: { id: "event", settings: { poster_id: "new" } } });
  await expect(service.poster("old", { code: "entry" })).rejects.toThrow("活动不存在");
  events.invite.mockResolvedValue({ invite: { id: "event", settings: { poster_id: "old" } } });
  expect(await service.poster("old", { code: "entry" })).toEqual(image);
  expect(events.poster).not.toHaveBeenCalled();
});
