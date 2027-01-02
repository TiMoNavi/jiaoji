import { afterEach, expect, it, vi } from "vitest";
import {
  interviewMessage,
  readSelection,
  saveSelection,
  type InterviewFile,
} from "../lib/interview-sources";

const original = { id: "old", kind: "file", status: "ready", title: "折纸.pdf" };
const upload = { ...original, id: "new" };
const link = {
  ...original,
  id: "web",
  title: "https://example.invalid/path?contact=42",
  kind: "link",
};
const photo = { ...original, id: "pic", kind: "photo" };
const pending = { ...original, id: "wait", status: "parsing" };
const materials = [original, upload, link, pending, photo];
const page = {
  draft_version: 0,
  material_ids: ["web"],
  materials_unavailable: false,
  materials,
};
const submitted: InterviewFile[] = [{ id: "new", kind: "file", name: "折纸.pdf" }];

function reply(...values: unknown[]) {
  const fetch = vi.fn(async (_path: string, _input: RequestInit) => Response.json(values.shift()));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
afterEach(() => vi.unstubAllGlobals());

it("只预选此前授权的链接和本次上传的编号，同名旧文件不自动读，照片不混入", async () => {
  const fetch = reply(page);
  const choices = await readSelection(submitted);
  expect(choices.ids).toEqual(["web", "new"]);
  expect(choices.rows.map((row) => row.id).sort()).toEqual(["new", "old", "web"]);
  expect(choices.rows.find((row) => row.id === "new")?.attached).toBe(true);
  expect(JSON.stringify(choices)).not.toContain("contact=42");
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch.mock.calls[0][0]).toBe("/api/me/profile/first-step");
});

it("保存只带草稿版本和本人选中的编号，允许全部撤回，保留零版本", async () => {
  const fetch = reply(page, { ...page, draft_version: 1, material_ids: [] });
  const choices = await readSelection(submitted);
  await saveSelection(choices, []);
  const [path, options] = fetch.mock.calls[1];
  expect(path).toBe("/api/me/profile/first-step");
  expect(options.method).toBe("PUT");
  expect(JSON.parse(String(options.body))).toEqual({ draft_version: 0, material_ids: [] });
});

it("读取失败和提交时已经移除的文件不能进入对话，不转而选同名旧文件", async () => {
  reply({ ...page, materials_unavailable: true }, { ...page, materials: [original] });
  await expect(readSelection(submitted)).rejects.toThrow(/核对/);
  await expect(readSelection(submitted)).rejects.toThrow(/不可用/);
});

it("无法确认保存结果、材料已撤回或服务不能复验时都不交给 AI", async () => {
  reply(
    page,
    { ...page, material_ids: ["old"] },
    { ...page, materials: [], material_ids: ["new"] },
    { ...page, material_ids: ["new"], materials_unavailable: true },
  );
  const choices = await readSelection(submitted);
  for (let i = 0; i < 3; i++) await expect(saveSelection(choices, ["new"])).rejects.toThrow(/重新/);
});

it("未知编号、重复选择、未完成项及超出 12 份都不会提交", async () => {
  const fetch = reply(page);
  const choices = await readSelection(submitted);
  for (const ids of [["missing"], ["new", "new"], ["wait"], ["pic"], Array(13).fill("old")]) {
    await expect(saveSelection(choices, ids)).rejects.toThrow();
  }
  expect(fetch).toHaveBeenCalledOnce();
});

it("给助手的消息只概括授权项数，不转发文件名、链接、编号或被取消的内容", () => {
  expect(interviewMessage("请问项目分工", 2, 0)).toContain("请问项目分工");
  expect(interviewMessage("", 2, 0)).toContain("2 份");
  expect(interviewMessage("", 0, 0)).toBe("");
  expect(interviewMessage("", 0, 1)).toContain("照片");
});
