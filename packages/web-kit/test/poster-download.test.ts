import { afterEach, expect, it, vi } from "vitest";
import { posterFilename, saveImage, toPng } from "../src/poster/download";

const avatar = "data:image/png;base64,YXZhdGFy";
const fallback = "data:image/png;base64,ZGVmYXVsdA==";
const background = "/api/invites/MAP234/poster/78f433fb-1daf-4915-aaa6-4e507816d4d6";
const png = "data:image/png;base64,cG9zdGVy";

function svg(...paths: string[]) {
  const hrefs = paths.slice();
  const attributes = new Map<string, string>();
  const images = paths.map((_, index) => ({
    getAttribute: () => hrefs[index],
    setAttribute: (name: string, value: string) => {
      if (name === "href") hrefs[index] = value;
    },
  }));
  const copy = {
    querySelectorAll: () => images,
    setAttribute: (name: string, value: string) => attributes.set(name, value),
  };
  const element = { cloneNode: () => copy } as unknown as SVGSVGElement;
  return { element, hrefs, attributes };
}

function canvas() {
  const drawImage = vi.fn();
  const bitmap = { width: 0, height: 0, getContext: () => ({ drawImage }), toDataURL: () => png };
  const link = { href: "", download: "", click: vi.fn() };
  const release = vi.spyOn(URL, "revokeObjectURL");
  vi.stubGlobal("document", { createElement: (name: string) => (name === "a" ? link : bitmap) });
  vi.stubGlobal(
    "XMLSerializer",
    class {
      serializeToString() {
        return "<svg/>";
      }
    },
  );
  vi.stubGlobal(
    "Image",
    class {
      async decode() {}
    },
  );
  vi.stubGlobal(
    "FileReader",
    class {
      result = "data:image/jpeg;base64,YmFjaw==";
      onload = () => {};
      readAsDataURL() {
        this.onload();
      }
    },
  );
  return { drawImage, bitmap, link, release };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("直接保存和弹窗使用同样的 1080×1920 图片，所有署名像素和本次背景一同内嵌", async () => {
  const { drawImage, bitmap, link, release } = canvas();
  const request = vi.fn(
    async () => new Response("image", { headers: { "Content-Type": "image/jpeg" } }),
  );
  vi.stubGlobal("fetch", request);
  const invitation = svg();
  const data = await toPng(invitation.element);
  saveImage(posterFilename("纸鸢会"), data);
  expect(data).toBe(png);
  expect(link).toMatchObject({ href: png, download: "纸鸢会-海报.png" });
  expect(link.click).toHaveBeenCalledOnce();
  expect(request).not.toHaveBeenCalled();
  const project = svg(avatar, background, fallback);
  expect(await toPng(project.element)).toBe(png);
  expect(project.hrefs).toEqual([avatar, "data:image/jpeg;base64,YmFjaw==", fallback]);
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith(background, expect.anything());
  expect(Object.fromEntries(project.attributes)).toEqual({ width: "1080", height: "1920" });
  expect(bitmap).toMatchObject({ width: 1080, height: 1920 });
  expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1080, 1920);
  expect(release).toHaveBeenCalledTimes(2);
});

it("导出不代取未经匿名核对的头像或外链，背景文件异常也要明确提示", async () => {
  const request = vi.fn(
    async () => new Response("<svg/>", { headers: { "Content-Type": "image/svg+xml" } }),
  );
  vi.stubGlobal("fetch", request);
  for (const path of [
    "/api/me",
    "/api/avatars/workshop?v=456",
    "https://outside.invalid/poster.png",
  ]) {
    await expect(toPng(svg(avatar, path).element)).rejects.toThrow("图片来源");
  }
  expect(request).not.toHaveBeenCalled();
  await expect(toPng(svg(background).element)).rejects.toThrow("背景图片无效");
});
