import { afterEach, expect, it, vi } from "vitest";
import { prepareMaterialReceipts, prepareMaterials } from "./materials";

const link = { name: "https://github.com/example/RepoSpace" };
const resume = { name: "简历.pdf", file: new File(["test"], "简历.pdf") };

function mockUpload(states: string[], failUpload = false) {
  const requests: string[] = [];
  const fetch = vi.fn(async (path: string, init: RequestInit) => {
    requests.push(`${init.method} ${path}`);
    if (path.endsWith("/links")) return Response.json({ id: "repo" });
    if (path.endsWith("/uploads"))
      return Response.json({
        material: { id: "pdf" },
        upload: { url: "/storage", fields: {} },
      });
    if (path !== "/api/materials") return Response.json({});
    const status = states.length > 1 ? states.shift() : states[0];
    if (status === "offline") throw new Error("offline");
    return Response.json({
      items: [
        { id: "repo", status: "ready", kind: "link" },
        { id: "old", status: "ready", title: resume.name, kind: "file" },
        ...(status === "missing" ? [] : [{ id: "pdf", title: resume.name, status, kind: "file" }]),
      ],
    });
  });
  vi.stubGlobal("fetch", fetch);
  vi.stubGlobal(
    "XMLHttpRequest",
    class {
      upload = {};
      status = failUpload ? 403 : 204;
      onload = () => {};
      open() {}
      send() {
        this.onload();
      }
    },
  );
  vi.useFakeTimers();
  return requests;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("等待处理后按提交时的编号给出逐份回执，同名历史简历不会被选中", async () => {
  mockUpload(["ready"]);
  const { ready } = await prepareMaterialReceipts([resume, link], () => {});
  expect(ready).toEqual([
    { entry: resume, id: "pdf", kind: "file" },
    { entry: link, id: "repo", kind: "link" },
  ]);
});

it("仓库先完成，简历暂缺或正在解析时不会拿旧的同名文件凑齐", async () => {
  const requests = mockUpload(["missing", "scanning", "parsing", "ready"]);
  const progress = vi.fn();
  const result = prepareMaterials([resume, link], progress);
  await vi.waitFor(() => expect(progress).toHaveBeenCalledTimes(2));
  await vi.advanceTimersByTimeAsync(7500);
  expect(await result).toEqual({ ready: [resume, link], problems: [] });
  expect(requests.filter((r) => r === "GET /api/materials")).toHaveLength(4);
});

it.each(["failed", "withdrawn", "parsing", "offline"])(
  "简历状态为 %s 时只交付可读的仓库",
  async (state) => {
    mockUpload(["parsing", state]);
    const progress = vi.fn();
    const result = prepareMaterials([link, resume], progress);
    await vi.waitFor(() => expect(progress).toHaveBeenCalledTimes(2));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(await result).toEqual({
      ready: [link],
      problems: [expect.stringContaining(resume.name)],
    });
  },
);

it("直传失败时撤回预留记录，保留成功的仓库", async () => {
  const requests = mockUpload(["missing"], true);
  const result = await prepareMaterials([resume, link], () => {});
  expect(requests).toContain("DELETE /api/materials/pdf");
  expect(requests).not.toContain("POST /api/materials/pdf/complete");
  expect(result.ready).toEqual([link]);
  expect(result.problems[0]).toContain("403");
});
