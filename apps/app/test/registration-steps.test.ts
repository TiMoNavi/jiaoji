import { afterEach, expect, it, vi } from "vitest";
import type { Pending } from "../components/flow/registration/steps";
import {
  initialForm,
  contactProblem,
  canContinue,
  chooseChannel,
  destination,
} from "../components/flow/registration/steps";
import {
  clearDraft,
  loadDraft,
  readRetry,
  saveDraft,
  saveRetry,
} from "../components/flow/registration/draft";

const id = "8511629a-7ede-4409-a154-cf1b98447614";
const second = "8511629a-7ede-4409-a154-cf1b98447615";
const pending: Pending = {
  draft_id: id,
  return_to: "/events",
  policy_versions: { privacy: "p", terms: "t", match: "m" },
};
const contact = { kind: "email" as const, value: "forest@example.test" };
const form = { ...initialForm(), name: "平舟", code: "MAP234", ...contact, step: 2 as const };
const agreed = { privacy: true, terms: true };
afterEach(() => vi.unstubAllGlobals());

function storage() {
  const values = new Map<string, string>();
  const sessionStorage = {
    setItem(key: string, value: string) {
      values.set(key, value);
    },
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    removeItem(key: string) {
      values.delete(key);
    },
  };
  vi.stubGlobal("window", { sessionStorage });
  return values;
}

it("三步必填各自核对，微信、手机号、邮箱只保留本人选中的一种", () => {
  expect(canContinue(initialForm(), agreed)).toBe(false);
  expect(canContinue({ ...form, step: 0, value: "" }, agreed)).toBe(true);
  const step = { ...form, step: 1 as const };
  expect(canContinue(step, { terms: false, privacy: false })).toBe(true);
  for (const kind of ["wechat_id", "phone", "email"] as const) {
    expect(canContinue({ ...step, kind, value: "  " }, agreed)).toBe(false);
    expect(contactProblem({ kind, value: "!" })).toBeTruthy();
  }
  expect(contactProblem({ kind: "phone", value: "+1 202-555-0143" })).toBeNull();
  expect(contactProblem({ kind: "wechat_id", value: "example_forest" })).toBeNull();
  expect(contactProblem({ kind: "email", value: "x".repeat(80) + "@example.test" })).toBeTruthy();
  expect(chooseChannel(form, "email")).toEqual(form);
  expect(chooseChannel(form, "phone")).toMatchObject({ kind: "phone", value: "" });
  expect(canContinue(form, { terms: true, privacy: false })).toBe(false);
  expect(canContinue({ ...form, value: "" }, agreed)).toBe(false);
  expect(canContinue(form, agreed)).toBe(true);
});

it("手填邀请码只用于返回邀请，明确的原活动、名单及其他入口优先", () => {
  expect(destination(pending, form.code)).toBe("/e/MAP234?join=1");
  expect(destination(pending, "")).toBe("/events");
  for (const return_to of ["/e/STAGE2?join=1", "/e/STAGE2?roster=link", "/me#contacts", "/chat"]) {
    expect(destination({ ...pending, return_to }, form.code)).toBe(return_to);
  }
});

it("同一待注册流程可恢复进度及未输完的值，不暂存授权、来源和无关属性", () => {
  const values = storage();
  const partial = { ...form, step: 1 as const, value: "forest@", agreed, unknown: "IGNORE" };
  saveDraft(pending, partial);
  const saved = Array.from(values.values()).join();
  expect(saved).not.toMatch(/agreed|terms|privacy|IGNORE|return_to|\/events/);
  expect(loadDraft(pending)).toEqual({ ...form, step: 1, value: "forest@" });
  expect(readRetry()).toBeNull();
  clearDraft();
  expect(values.size).toBe(0);
});

it("相同入口更换注册身份、过期或无标记时不显示旧联系方式", () => {
  const values = storage();
  saveDraft(pending, form);
  expect(loadDraft({ ...pending, draft_id: second })).toBeNull();
  expect(values.size).toBe(0);
  saveDraft({ ...pending, draft_id: undefined }, form);
  expect(values.size).toBe(0);
  const now = Date.now();
  saveDraft(pending, form, now);
  expect(loadDraft(pending, now + 600_000)).toBeNull();
  expect(values.size).toBe(0);
});

it("账号已创建时仅保留补存所需内容，不带名单核验码与扫码令牌", () => {
  const values = storage();
  saveRetry({ owner: id, target: "/e/MAP234?roster=private-key" }, form);
  expect(readRetry()).toMatchObject({ owner: id, target: "/e/MAP234", ...contact });
  saveRetry({ owner: id, target: "/checkin?t=one-time" }, form);
  const saved = Array.from(values.values()).join();
  expect(saved).not.toMatch(/平舟|private-key|one-time|privacy|terms/);
  expect(loadDraft(pending)).toBeNull();
  expect(readRetry()).toBeNull();
});

it("无法用浏览器暂存仍可填写，损坏的缓存不会恢复", () => {
  const values = storage();
  saveDraft(pending, form);
  for (const key of values.keys()) values.set(key, "{");
  expect(loadDraft(pending)).toBeNull();
  vi.stubGlobal("window", {
    get sessionStorage() {
      throw new Error("denied");
    },
  });
  expect(() => saveDraft(pending, form)).not.toThrow();
  expect(loadDraft(pending)).toBeNull();
  expect(() => clearDraft()).not.toThrow();
});
