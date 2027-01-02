import type * as Schema from "@jiaoji/schema";
import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { creationCard, startingTemplates, type CreationCard } from "@jiaoji/schema";
import {
  applyFill,
  blank,
  eventInfo,
  groups,
  missing,
  pickTemplate,
  publishLabel,
  timeText,
  weekendDates,
  type Form,
} from "../src/create-event/model";
import { previewRows } from "../src/create-event/preview";
import { openDraft } from "../src/create-event/storage";
import { parseInvitees, rosterPacket } from "../src/create-event/roster";

vi.mock("@jiaoji/schema", async (original) => {
  const schema = await original<typeof Schema>();
  const templates = schema.startingTemplates.map((template, index) => {
    const creation: CreationCard = {
      ...schema.creationCard(template),
      group: index < 2 ? "together" : "other-" + index,
      variant: "分支" + index,
      competition: index === 2,
    };
    return { ...template, creation };
  });
  return {
    ...schema,
    startingTemplates: templates,
    creationGroups: () => schema.creationGroups(templates),
    eventTemplate: (id: string) => templates.find((t) => t.id === id)!,
  };
});

afterEach(() => vi.unstubAllGlobals());

it("按说明合并选项并使用配置顺序，切换细分模板保留本人选择", () => {
  const group = groups.find((group) => group.card.group === "together")!;
  const [first, second] = group.templates;
  expect(first.order).toBeLessThanOrEqual(second.order);
  expect(pickTemplate(first).join).toBe(first.setup.join);
  const form = { ...blank(), ...pickTemplate(first), join: "roster" as const };
  const variant = { ...form, ...pickTemplate(second, form) };
  expect(variant).toMatchObject({ template: second.id, join: "roster" });
  expect(previewRows(variant)).toContainEqual(["variant", "类型", creationCard(second).variant]);
  expect(eventInfo(variant)).not.toHaveProperty("competition_entry");
});

it.each(["team", "individual", "either"] as const)("参赛方式 %s 只由模板说明开启", (entry) => {
  const form = { ...blank(), ...pickTemplate(startingTemplates[2]), entry };
  expect(eventInfo(form).competition_entry).toBe(entry);
  expect(previewRows(form).find((row) => row[0] === "entry")).toBeTruthy();
  const without = { ...form, ...pickTemplate(startingTemplates[0]) };
  expect(eventInfo(without)).not.toHaveProperty("competition_entry");
});

it("补齐位置随缺项更新，时间和地点都可待定，时间待定与手动推进互斥", () => {
  const first = blank();
  expect(publishLabel(first)).toBe("还差名称、时间、地点");
  const form: Form = {
    ...first,
    title: "纸桥工坊",
    mode: "pending",
    date: "2027-04-06",
    from: "13:45",
    until: "18:00",
  };
  expect(eventInfo(form)).toMatchObject({
    time_pending: true,
    untimed: false,
    starts_at: null,
    ends_at: null,
  });
  expect(publishLabel(form)).toBe("补上地点就能发布");
  expect(missing(form)[0].field).toBe("location");
  form.location = "地点待定";
  expect(publishLabel(form)).toBe("发布");
  expect(timeText(eventInfo(form))).toBe("时间待定");
  expect(eventInfo({ ...form, mode: "manual" })).toMatchObject({
    untimed: true,
    time_pending: false,
    starts_at: null,
    ends_at: null,
  });
  expect(publishLabel({ ...form, capacity: "5001" })).toBe("改好人数就能发布");
  expect(eventInfo({ ...form, capacity: "52" }).waitlist_enabled).toBe(true);
  expect(eventInfo({ ...form, capacity: "52", wait: false }).waitlist_enabled).toBe(false);
});

it("时间按北京时间处理，允许跨日并拒绝倒序", () => {
  const days = weekendDates(new Date("2026-12-30T09:00:00Z"));
  expect(days.map((day) => day.date)).toEqual(["2027-01-02", "2027-01-03"]);
  const form: Form = {
    ...blank(),
    mode: "fixed",
    date: days[0].date,
    through: days[1].date,
    from: "23:00",
    until: "08:00",
  };
  expect(eventInfo(form).starts_at).toBe("2027-01-02T23:00:00+08:00");
  expect(timeText(eventInfo(form))).toContain("周日");
  expect(missing({ ...form, through: "" })).toContainEqual({ field: "time", title: "时间" });
});

it("一句话没有给人数、地点或结束时间时，不补时间或编造其他值", () => {
  const form = applyFill(blank(), { title: "折纸工坊", starts_at: "2027-01-01T05:00:00.000Z" });
  expect(form).toMatchObject({
    title: "折纸工坊",
    step: 1,
    location: "",
    capacity: "",
    from: "13:00",
    until: "",
  });
  expect(eventInfo(form).ends_at).toBeNull();
  expect(
    applyFill(blank(), { template_id: startingTemplates[0].id, join_policy: "approval" }),
  ).toMatchObject({ join: "approval", step: 2, mode: "blank", capacity: "", location: "" });
});

it.each([
  "小星",
  "小星 陈禾",
  "小星 手机 1234",
  "学号 2027101",
  "小星 99999999999",
  "小星 1E+17",
  "小星 学号 陈禾",
  "小星 13700000001\n阿纸 +8613700000001",
  "小星 202701\n陈禾 学号 202701",
])("有一行只有姓名、凭据无效或重复即整份拦下（%#）", (source) => {
  expect(parseInvitees(source)).toMatchObject({
    rows: [],
    error: expect.stringMatching(/第 .* 行/),
  });
});

it("混合名单按手机和学号核对，不能只有姓名，名单绝不写入海报与活动信息", () => {
  const form: Form = {
    ...blank(),
    ...pickTemplate(startingTemplates[0]),
    join: "roster",
    roster: "小星 学号 00277\n木叶，13700000001",
  };
  const { rows } = parseInvitees(form.roster);
  expect(rows).toHaveLength(2);
  expect(() => rosterPacket(rows, false)).toThrow("告知");
  expect(missing(form).at(-1)?.field).toBe("roster");
  const imported = rosterPacket(rows, true);
  expect(imported.methods).toEqual(["phone", "student"]);
  expect(Buffer.from(imported.content, "base64").toString("utf8")).toContain("小星,,00277");
  expect(JSON.stringify([eventInfo(form), previewRows(form)])).not.toMatch(
    /13700000001|00277|小星|木叶/,
  );
});

function memory() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
    removeItem: (k: string) => data.delete(k),
  };
}

it("草稿按账号和当前标签页恢复，普通存储没有名单，冲突和清空都不会串名单", () => {
  const ordinary = memory();
  const tab = memory();
  vi.stubGlobal("localStorage", ordinary);
  vi.stubGlobal("sessionStorage", tab);
  const owner = randomUUID();
  const first = openDraft(owner);
  const form: Form = {
    ...first.initial,
    ...pickTemplate(startingTemplates[0]),
    step: 2,
    join: "roster",
    title: "纸桥工坊",
    roster: "陈禾 13700000001",
    informed: true,
  };
  expect(first.save(form)).toBe("");
  expect([...ordinary.data.values()].join("")).not.toMatch(/陈禾|13700000001/);
  expect(openDraft(owner).initial).toEqual(form);
  expect(openDraft(randomUUID()).restored).toBe(false);
  vi.stubGlobal("sessionStorage", memory());
  const other = openDraft(owner);
  expect(other.initial).toMatchObject({ roster: "", informed: false, title: "纸桥工坊" });
  expect(other.warning).toContain("重新粘贴");
  other.save({ ...other.initial, title: "折纸工坊" });
  expect(() => first.assertCurrent()).toThrow("刷新");
  expect(first.save(null)).toContain("刷新");
  vi.stubGlobal("sessionStorage", tab);
  const latest = openDraft(owner);
  expect(latest.initial).toMatchObject({ title: "折纸工坊", roster: "", informed: false });
  latest.save(null);
  expect(openDraft(owner).restored).toBe(false);
  expect(tab.data.size).toBe(0);
});

it("旧字段缺失或本机草稿损坏时不冒用操作编号", () => {
  const owner = randomUUID();
  const storage = memory();
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("sessionStorage", memory());
  const prior = openDraft(owner);
  prior.save({ ...prior.initial, step: 3 });
  const next = openDraft(owner);
  expect(next.restored).toBe(false);
  expect(next.initial.request).not.toBe(prior.initial.request);
  expect(next.warning).toContain("读不出来");
});
