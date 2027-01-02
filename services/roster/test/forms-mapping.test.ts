import { expect, it } from "vitest";
import {
  RegistrationFormChange,
  RegistrationProfileFields,
  RegistrationReusable,
} from "@jiaoji/schema";
import { many, owner, single, text } from "./fixtures/registration-form";

const role = { ...single, label: "你的身份", target: "role" };
const skills = { ...many, label: "你会什么", target: "skills" };
const contact = {
  ...text,
  label: "联系电话",
  target: "contact",
  contact_purpose: "会场临时调整时通知你",
};
const accepts = (...questions: unknown[]) =>
  RegistrationFormChange.safeParse({ enabled: true, version: 0, questions }).success;

it("沿用旧版主办方专用题，只有显式的身份和技能可映射，名单建议不做来源", () => {
  expect(accepts(text, single, many)).toBe(true);
  expect(accepts(role, skills, contact)).toBe(true);
  expect(accepts({ ...text, target: "organizer", prefill_field: "role" })).toBe(true);
  for (const target of ["role", "skills", "contact"]) {
    expect(accepts({ ...text, target, prefill_field: "role" })).toBe(false);
  }
  expect(accepts({ ...many, target: "role" })).toBe(false);
  expect(accepts(role, { ...text, target: "role" })).toBe(false);
  expect(accepts(skills, { ...text, target: "skills" })).toBe(false);
  expect(accepts(role, { ...text, active: false, target: "role" })).toBe(true);
  expect(accepts({ ...text, target: "seek" })).toBe(false);
});

it("联系方式题必须单独设为短答并填写明确用途，其他题不能混用用途", () => {
  for (const purpose of [undefined, "", " ", "\u200B", "用途\n用途", "甲".repeat(121)]) {
    expect(accepts({ ...contact, contact_purpose: purpose })).toBe(false);
  }
  expect(accepts({ ...contact, prefill_field: "name" })).toBe(false);
  expect(accepts({ ...single, target: "contact", contact_purpose: "发班车通知" })).toBe(false);
  expect(accepts({ ...role, contact_purpose: "发班车通知" })).toBe(false);
  expect(accepts({ ...contact, contact_purpose: "甲".repeat(120) })).toBe(true);
  expect(accepts({ ...text, label: "请留下手机号码" })).toBe(false);
  expect(accepts({ ...role, label: "请提供你的微信号" })).toBe(false);
});

it("直接填写电话或社交账号也要声明用途，技能题中的平台名称不受影响", () => {
  for (const label of [
    "电话",
    "微信",
    "QQ",
    "手机号",
    "请填写你的微信",
    "联络电话",
    "WX",
    "WeChat ID",
  ]) {
    expect(accepts({ ...text, label })).toBe(false);
    expect(accepts({ ...role, label })).toBe(false);
    expect(accepts({ ...contact, label })).toBe(true);
  }
  expect(accepts({ ...skills, label: "你会开发微信小程序吗？" })).toBe(true);
  const options = [
    { id: "x", label: "wx:demo_001" },
    { id: "y", label: "电路" },
  ];
  expect(accepts({ ...skills, options })).toBe(false);
});

it("本人复用契约仅有两项，隔离联系方式、私有项和不可见字符", () => {
  const allowed = { role: "创客", skills: ["单片机", "微信小程序"] };
  const payload = { user_id: owner.user_id, current: allowed, previous: {} };
  expect(RegistrationReusable.parse(payload).current).toEqual(allowed);
  expect(RegistrationReusable.safeParse({ ...payload, user_id: undefined }).success).toBe(false);
  for (const value of [
    "demo@example.invalid",
    "wx:demo_001",
    "ＷＸ：robot_A",
    "微信号：abc",
    "手机号：123456",
    "weixin_demo123",
    "微信：demo-123",
    "vx_sample99",
    "＋８６ １３９ ００００ ００００",
    "https://example.invalid/",
    "\u200B",
    "QQ:123456",
    "电路\n研发",
  ]) {
    expect(RegistrationProfileFields.safeParse({ role: value }).success).toBe(false);
    expect(RegistrationProfileFields.safeParse({ skills: [value] }).success).toBe(false);
  }
  for (const bad of [
    { role: "甲".repeat(121) },
    { skills: [] },
    { skills: ["甲".repeat(81)] },
    { skills: ["测试", "测试"] },
    { contact: "只给主办方" },
    { skills: Array.from({ length: 21 }, (_, i) => "技能" + i) },
  ])
    expect(RegistrationProfileFields.safeParse(bad).success).toBe(false);
});
