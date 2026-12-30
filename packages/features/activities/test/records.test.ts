import { it, expect } from "vitest";
import { blockDefinition, type RecordField, type RecordKind } from "@jiaoji/schema";
import { loadPages } from "../src/module-pages";
import { displayOf } from "../src/module-view";
import { stageOf } from "../src/activity-state";
import { rules, type RecordActivity } from "../src/records/view";
import { beginEdit, changeSettings } from "../src/records/settings";
import { hiddenPicture } from "../src/records/member";
import { localImage } from "../src/records/image";
import { choicesFor, readForm } from "../src/records/answers";

function sample(kind: RecordKind): RecordActivity {
  return {
    id: "first",
    kind,
    title: "沿河散步",
    links: {},
    version: 4,
    open: true,
    config: { closes_at: null },
    data: { mine: [], count: 0 },
  };
}

it.each(["article", "survey", "poll", "relay"] as const)(
  "%s 共用设置、参加页和本实例通知",
  async (kind) => {
    const item = sample(kind);
    expect(rules(item)).toEqual(blockDefinition(kind).collection);
    const pages = await loadPages(kind);
    expect(pages.Member).toBe((await loadPages("article")).Member);
    expect(pages.Settings).toBe((await loadPages("article")).Settings);
    const display = displayOf(kind);
    expect(display.brief(item)).toBeTruthy();
    const notice = {
      kind: "activity_update" as const,
      event_id: "event",
      version: 4,
      target_id: "first",
    };
    expect(display.notice?.matches(item, notice, true)).toBe(true);
    expect(display.notice?.matches(item, notice, false)).toBe(false);
    expect(display.notice?.matches({ ...item, id: "second" }, notice, true)).toBe(false);
    expect(display.notice?.matches({ ...item, version: 5 }, notice, true)).toBe(false);
  },
);

it("未到开放时间或已截止时按钮不可用，名额和已占数来自本实例", () => {
  const item = sample("relay");
  item.config = {
    capacity: 5,
    opens_at: "2037-01-01T00:00:00Z",
    closes_at: "2037-01-02T00:00:00Z",
  };
  item.data.count = 3;
  const start = Date.parse(item.config.opens_at!);
  expect(stageOf(item, false, start - 1)).toBe("upcoming");
  expect(stageOf(item, false, start)).toBe("active");
  expect(stageOf(item, true, start)).toBe("ended");
  expect(stageOf(item, false, Date.parse(item.config.closes_at!))).toBe("past");
  expect(displayOf(item.kind).brief(item)).toContain("3 / 5");
});

it("提交确认只显示已声明的问题，保留多选，不能略过必填", () => {
  const fields: RecordField[] = [
    { id: "intro", label: "说明", type: "long" },
    { id: "place", label: "地点", type: "multiple", required: true, choices: ["北岸", "南岸"] },
  ];
  const data = new FormData();
  data.append("intro", "  沿河集合  ");
  data.append("unknown", "未声明");
  expect(() => readForm(fields, data)).toThrow(/地点/);
  data.append("place", "北岸");
  data.append("place", "南岸");
  expect(readForm(fields, data)).toEqual({ intro: "沿河集合", place: ["北岸", "南岸"] });
  expect(() => readForm([fields[0]!], new FormData())).toThrow(/至少填写一项/);
});

it("本地选图在解码前拒绝伪装格式、SVG 和过大文件", async () => {
  for (const file of [
    new File(["<svg/>"], "map.svg", { type: "image/svg+xml" }),
    new File(["<svg/>"], "map.png", { type: "image/png" }),
    new File([new Uint8Array([255, 216, 255]), new Uint8Array(8 * 1024 * 1024)], "map.jpg", {
      type: "image/jpeg",
    }),
  ])
    await expect(localImage(file)).rejects.toThrow(/请选择/);
});

it("两份配置同为 stored 时，换图草稿仍持有编辑时的版本，不能采用后到的版本", () => {
  const first = sample("article");
  first.config.image = "stored";
  const next = { ...first, version: first.version + 1, config: { ...first.config } };
  const initial = beginEdit(first);
  const draft = changeSettings(initial, { image: "local image" });
  const refreshed = beginEdit(next);
  expect(initial.config).toEqual(refreshed.config);
  expect(initial).not.toEqual(refreshed);
  expect(changeSettings(draft, { body: "继续编辑" })).toEqual({
    id: first.id,
    version: first.version,
    config: { ...first.config, image: "local image", body: "继续编辑" },
  });
});

it("选填的单选题可以清空，核对记录不带空白选项；必填单选和多选不加空选项", () => {
  const field: RecordField = {
    id: "place",
    label: "地点",
    type: "single",
    choices: ["北岸", "南岸"],
  };
  expect(choicesFor(field)).toEqual(["北岸", "南岸", ""]);
  expect(choicesFor({ ...field, required: true })).toEqual(field.choices);
  expect(choicesFor({ ...field, type: "multiple" })).toEqual(field.choices);
  const form = new FormData();
  form.set("place", "北岸");
  form.set("other", "已填写");
  form.set("place", "");
  expect(readForm([field, { id: "other", label: "提示", type: "short" }], form)).toEqual({
    other: "已填写",
  });
});

it("纯配图在展示截止、整场结束后有明确说明，开放时和非图文不出现错误提示", () => {
  const item = sample("article");
  item.data.content = {};
  expect(hiddenPicture(item, "past")).toContain("截止");
  expect(hiddenPicture(item, "ended")).toContain("结束");
  expect(hiddenPicture(item, "active")).toBeUndefined();
  item.data.content.body = "仍可查看正文";
  expect(hiddenPicture(item, "past")).toBeUndefined();
  expect(hiddenPicture(sample("poll"), "past")).toBeUndefined();
});
