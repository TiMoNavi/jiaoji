import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { visitorFallback } from "@jiaoji/api-client";
import { posterAvatar, posterBackgroundPath, type PosterSource } from "../src/poster/model";
import { PosterGraphic } from "../src/poster/poster";
import { preparePortraits } from "../src/poster/portraits";
import { verifyPoster } from "../src/poster/poster-dialog";

const account = "/api/avatars/workshop-03?v=1825516800000";
const lookup = "/api/avatars/workshop-03";
const page = "/api/profiles/workshop-03/page";
const mediaId = "dea32a32-87ab-4ca7-a555-79dcee1fb5ca";
const media = "/api/profiles/workshop-03/media/" + mediaId;
const source = (avatar = account): PosterSource => ({
  host: "project",
  values: { title: "折纸工坊" },
  lists: { gaps: [] },
  links: {},
  credits: [
    { name: "素叶", avatar },
    { name: "木桐", work: "画图" },
  ],
});
const png = (text: string) => "data:image/png;base64," + btoa(text);
const picture = (text: string, type = "image/png") =>
  new Response(text, { headers: { "Content-Type": type } });
const denied = () => new Response(null, { status: 404 });
const signal = new AbortController().signal;

function drawing() {
  const close = vi.fn();
  const drawImage = vi.fn();
  vi.stubGlobal("createImageBitmap", async (blob: Blob) => {
    const data = await blob.text();
    if (data === "broken") throw Error("图片损坏");
    return { width: data === "oversized" ? 5000 : 256, height: 128, data, close };
  });
  function createElement(tag: string) {
    expect(tag).toBe("canvas");
    let pixels = "";
    const getContext = () => ({
      drawImage: (image: { data: string }, ...numbers: number[]) => {
        pixels = image.data;
        drawImage(...numbers);
      },
    });
    return { getContext, toDataURL: () => png(pixels) };
  }
  vi.stubGlobal("document", { createElement });
  return { close, drawImage };
}

function publication(avatar: object = { src: account }, changes: object = {}) {
  return Response.json({
    viewer: "anyone",
    profile: {
      scope: "global",
      owner: { displayName: "木桐", handle: "workshop-03", avatar },
      meta: { view: "anyone", publishedNo: 2, updatedAt: "2030-06-01T12:30:00Z" },
      ...changes,
    },
  });
}

function network(current: () => Response, visitor = () => publication()) {
  const fetcher = vi.fn(async (path: string, init: RequestInit) => {
    expect(init).toMatchObject({
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    if (path === visitorFallback) return picture("cartoon");
    if (path === page) return visitor();
    if (path === account || path === media) return current();
    throw Error("不应读取其他图片");
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

afterEach(() => vi.unstubAllGlobals());

it("输入仅限账号头像入口，拒绝跨域、其他用途图片和任意接口", () => {
  expect(posterAvatar(account)).toBe(account);
  expect(posterAvatar(lookup)).toBe(lookup);
  for (const path of [
    "/api/profiles/hello/media/dea32a32-87ab-4ca7-a555-79dcee1fb5ca",
    "https://outside.invalid" + account,
    "//outside.invalid" + account,
    "/api/avatars/map%2Fle?v=5",
    "/api/avatars/maple?v=",
    "/api/avatars/../me?v=3",
    "/api/avatars/null?v=2",
    "/api/me/avatar",
    "blob:https://outside.invalid/image",
    "data:image/png;base64,AA",
    account + "&redirect=https://remote.invalid",
  ]) {
    expect(posterAvatar(path)).toBeUndefined();
    expect(posterBackgroundPath(path)).toBeNull();
  }
  vi.stubGlobal("window", { location: { origin: "https://site.invalid" } });
  expect(posterBackgroundPath("blob:https://site.invalid.evil/blob")).toBeNull();
  expect(posterBackgroundPath("blob:https://site.invalid/image")).toBeTruthy();
});

it("已授权头像和默认图都只嵌入重绘像素，SVG 不发登录态请求，不输出地址或文字头像", async () => {
  const { drawImage, close } = drawing();
  const fetcher = network(() => picture("approved", "image/webp"));
  for (const host of ["team", "project"]) {
    const material = { ...source(), host };
    const portraits = await preparePortraits(material, signal);
    const html = renderToStaticMarkup(
      createElement(PosterGraphic, { id: "sample", source: material, portraits }),
    );
    expect(html).toContain(png("approved"));
    expect(html).toContain(png("cartoon"));
    expect(html).toContain("素叶");
    expect(html).toContain("木桐");
    expect(html).toContain("画图");
    expect(html).not.toMatch(/workshop|api\/avatars|>素<|>木<|default-circle/);
  }
  expect(fetcher).toHaveBeenCalledTimes(6);
  expect(drawImage).toHaveBeenCalledWith(64, 0, 128, 128, 0, 0, 120, 120);
  expect(close).toHaveBeenCalledTimes(4);
});

it("非公开、已撤下、坏图、尺寸不合格或无法读取时同一张海报只需一份卡通图", async () => {
  drawing();
  for (const response of [
    denied,
    () => picture("no", "image/svg+xml"),
    () => picture("broken"),
    () => picture("oversized"),
    () => picture("x".repeat(256 * 1024 + 1)),
    () => {
      throw Error("离线");
    },
  ]) {
    const fetcher = network(response);
    const portraits = await preparePortraits(source(), signal);
    expect([...portraits.values()]).toEqual([{ path: visitorFallback, png: png("cartoon") }]);
    expect(fetcher.mock.calls.map(([path]) => path)).toEqual([page, account, visitorFallback]);
  }
});

it("只有公开版指定的独立头像才可替代账号图，保存前如已撤回则不再交付", async () => {
  drawing();
  for (const reference of [account, lookup]) {
    const material = source(reference);
    const fetcher = network(
      () => picture("portrait"),
      () => publication({ src: media, mediaId }),
    );
    const portraits = await preparePortraits(material, signal);
    expect(portraits.get(reference)).toEqual({ path: media, png: png("portrait") });
    expect(fetcher.mock.calls.map(([path]) => path)).toEqual([page, media, visitorFallback]);
    const ready = { source: material, read: async () => material, portraits };
    const fresh = network(() => picture("old"), denied);
    await expect(verifyPoster(ready, signal)).rejects.toThrow("重新生成");
    expect(fresh.mock.calls.map(([path]) => path)).toEqual([page]);
  }
});

it("无权公开、同场视图、换版、非本人、相册或媒体编号不匹配时都不请求原图", async () => {
  drawing();
  for (const visitor of [
    denied,
    () => publication({ src: account + "2" }),
    () => publication({ src: media }),
    () => publication({ src: media, mediaId: "ac38d38f-0667-4fa6-aaac-9f243592b822" }),
    () => publication({ src: media.replace("workshop-03", "workshop-04"), mediaId }),
    () =>
      publication(
        {},
        { owner: { handle: "workshop-04", displayName: "纸鸢", avatar: { src: account } } },
      ),
    () => publication({ src: account }, { meta: { view: "event", publishedNo: 1 } }),
    () => publication({ src: account }, { meta: { view: "anyone", draftVersion: 1 } }),
    () => publication({ src: account }, { scope: "event" }),
    () => publication({}, { facts: [{ data: { image: { src: media, mediaId } } }] }),
  ]) {
    const fetcher = network(() => picture("private"), visitor);
    const portraits = await preparePortraits(source(), signal);
    expect([...portraits.keys()]).toEqual([visitorFallback]);
    expect(fetcher.mock.calls.map(([path]) => path)).toEqual([page, visitorFallback]);
  }
});

it("海报不印的名字和未显示的成员不读图，外链不能代替默认图", async () => {
  drawing();
  const fetcher = network(() => picture("approved"));
  const material = source("https://outside.invalid/a.jpg");
  material.credits = [
    { name: "wx:paper3456", avatar: account },
    ...material.credits!,
    { name: "纸桥" },
    { name: "泡沫" },
    { name: "桃枝", avatar: account },
  ];
  material.total = 7;
  const portraits = await preparePortraits(material, signal);
  expect([...portraits.keys()]).toEqual([visitorFallback]);
  expect(fetcher.mock.calls.map(([path]) => path)).toEqual([visitorFallback]);
});

it("署名不变但撤回公开权限或换图，不能交付旧 PNG，取消不继续", async () => {
  drawing();
  const material = source();
  network(() => picture("approved"));
  const portraits = await preparePortraits(material, signal);
  const ready = { source: material, read: async () => material, portraits };
  await expect(verifyPoster(ready, signal)).resolves.toBeUndefined();
  network(denied);
  await expect(verifyPoster(ready, signal)).rejects.toThrow("重新生成");
  network(() => picture("new"));
  await expect(verifyPoster(ready, signal)).rejects.toThrow("重新生成");
  await expect(preparePortraits(material, AbortSignal.abort())).rejects.toThrow();
});
