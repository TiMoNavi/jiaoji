import { afterEach, expect, it, vi } from "vitest";
import { postAttachment, uploadImage, uploadPhoto } from "../src";

const blob = new Blob(["photo"]);
const ticket = { url: "/store", fields: { id: "file" } };
const file = new File(["work"], "作品.txt");
const image = { blob, width: 640, height: 480 };

function intercept() {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  return request;
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const actions = [
  { name: "头像", upload: (signal: AbortSignal) => uploadPhoto(blob, signal) },
  { name: "广场图片", upload: (signal: AbortSignal) => uploadImage("a", image, signal) },
  { name: "作品附件", upload: (signal: AbortSignal) => postAttachment(ticket, file, signal) },
];

it.each(actions)("$name 允许页面在开始前或上传中取消", async ({ upload }) => {
  const request = intercept().mockImplementation(
    (_url, init) =>
      new Promise((_yes, no) => {
        init?.signal?.addEventListener("abort", () => no(init.signal?.reason), { once: true });
      }),
  );
  const controller = new AbortController();
  const result = upload(controller.signal);
  controller.abort();
  await expect(result).rejects.toThrow("已取消上传");
  await expect(upload(controller.signal)).rejects.toThrow("已取消上传");
  expect(request).toHaveBeenCalledTimes(1);
});

it.each(actions)("$name 受两分钟保护，区分网络故障和超时", async ({ upload }) => {
  const timer = new AbortController();
  const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(timer.signal);
  const request = intercept().mockRejectedValueOnce(new Error("disconnected"));
  const caller = new AbortController();
  await expect(upload(caller.signal)).rejects.toThrow("网络连接失败");
  request.mockImplementationOnce(async () => {
    timer.abort(new DOMException("", "TimeoutError"));
    return Response.json({});
  });
  await expect(upload(caller.signal)).rejects.toThrow("上传超时");
  expect(timeout).toHaveBeenCalledWith(120_000);
  expect(caller.signal.aborted).toBe(false);
});

it("图片保留服务给出的修改建议，空回执不算成功", async () => {
  const request = intercept()
    .mockResolvedValueOnce(
      Response.json(
        { error: { code: "invalid", message: "请缩小照片后重新选择" } },
        { status: 413 },
      ),
    )
    .mockResolvedValueOnce(new Response(null));
  await expect(uploadImage("a+b", image)).rejects.toThrow("请缩小照片");
  expect(request.mock.calls[0]?.[0]).toBe("/api/events/a%2Bb/images?w=640&h=480");
  await expect(uploadPhoto(blob)).rejects.toThrow("未收到上传结果");
});

it("新广场上传图片指向指定入口，尺寸参数保持不变", async () => {
  const request = intercept().mockResolvedValueOnce(Response.json({ id: "photo" }));
  const id = "d0897fef-cdd5-4394-9cf4-de4bfdfcabf4";
  await uploadImage("a+b", image, undefined, id);
  expect(request.mock.calls[0]?.[0]).toBe("/api/events/a%2Bb/images?w=640&h=480&instance_id=" + id);
});
