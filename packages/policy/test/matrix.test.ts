/**
 * 权限矩阵测试（08 第 3 节）：数据类型 × 五种受众 × 三种用途。
 * 00 建立框架与基础用例；21 按完整规则扩展 DATA_TYPES 和期望表。
 */
import { AI_USES, AUDIENCES, VIEWER_KINDS } from "@jiaoji/schema";
import type { AiUse, Audience, Viewer } from "@jiaoji/schema";
import { describe, expect, it } from "vitest";
import type { PolicyFact } from "../src/index";
import { canCite, canSee, usableFor } from "../src/index";

const EVENT_A = "11111111-1111-4111-8111-111111111111";
const EVENT_B = "22222222-2222-4222-8222-222222222222";

interface DataType {
  name: string;
  fact: (audience: Audience) => PolicyFact;
}

const DATA_TYPES: DataType[] = [
  {
    name: "已确认的全局事实",
    fact: (audience) => ({ audience, aiUse: [...AI_USES], eventId: null, status: "confirmed" }),
  },
  {
    name: "活动 A 的本场想找",
    fact: (audience) => ({ audience, aiUse: [...AI_USES], eventId: EVENT_A, status: "confirmed" }),
  },
  {
    name: "已撤回的事实",
    fact: (audience) => ({ audience, aiUse: [...AI_USES], eventId: null, status: "withdrawn" }),
  },
  {
    name: "未确认的草稿事实",
    fact: (audience) => ({ audience, aiUse: [...AI_USES], eventId: null, status: "draft" }),
  },
  {
    name: "其他活动的已确认事实",
    fact: (audience) => ({ audience, aiUse: [...AI_USES], eventId: EVENT_B, status: "confirmed" }),
  },
  {
    name: "只授权用于排序的已确认事实",
    fact: (audience) => ({ audience, aiUse: ["match_rank"], eventId: null, status: "confirmed" }),
  },
];

const RANK: Record<Audience, number> = { public: 0, members: 1, event: 2, connected: 3, owner: 4 };
const VIEWER_RANK: Record<Viewer["kind"], number> = {
  anyone: 0,
  member: 1,
  event: 2,
  connected: 3,
  owner: 4,
};

/** 期望表：声明式地写出“谁能看到什么”，与实现分开写，避免同一处错误 */
function expectedSee(dt: DataType, audience: Audience, viewer: Viewer): boolean {
  if (viewer.kind === "owner") return true;
  const f = dt.fact(audience);
  if (f.status !== "confirmed") return false;
  if (f.eventId) {
    if (viewer.eventId !== f.eventId) return false;
    if (VIEWER_RANK[viewer.kind] < 2) return false;
  }
  return RANK[audience] <= VIEWER_RANK[viewer.kind];
}

function expectedUse(dt: DataType, audience: Audience, purpose: AiUse, eventId: string | null) {
  const f = dt.fact(audience);
  if (f.status === "withdrawn" || !f.aiUse.includes(purpose)) return false;
  if (purpose === "build") return true;
  if (f.status !== "confirmed") return false;
  if (f.eventId && f.eventId !== eventId) return false;
  return true;
}

describe.each(DATA_TYPES)("权限矩阵：$name", (dt) => {
  describe.each([...AUDIENCES])("受众 %s", (audience) => {
    const fact = dt.fact(audience);
    // 访问者都“通过活动 A 的入口”访问，且与主人同场
    it.each([...VIEWER_KINDS])("访问者 %s · canSee", (kind) => {
      const viewer: Viewer = { kind, eventId: EVENT_A };
      expect(canSee(viewer, { sharedEvent: true }, fact)).toBe(expectedSee(dt, audience, viewer));
    });

    it.each([...AI_USES])("用途 %s · 活动 A 中", (purpose) => {
      const ctx = { matchConsent: true, eventId: EVENT_A };
      expect(usableFor(purpose, fact, ctx)).toBe(expectedUse(dt, audience, purpose, EVENT_A));
    });

    it.each([...AI_USES])("用途 %s · 跨活动", (purpose) => {
      const ctx = { matchConsent: true, eventId: null };
      expect(usableFor(purpose, fact, ctx)).toBe(expectedUse(dt, audience, purpose, null));
    });
  });
});

const confirmed = (over: Partial<PolicyFact> = {}): PolicyFact => ({
  audience: "public",
  aiUse: ["build", "match_rank", "match_cite"],
  eventId: null,
  status: "confirmed",
  ...over,
});
const sameEvent = { sharedEvent: true };

describe("授权与活动范围", () => {
  it("关闭“允许用于推荐”后，所有 match_* 立即失效，build 不受影响", () => {
    const ctx = { matchConsent: false, eventId: EVENT_A };
    expect(usableFor("match_rank", confirmed(), ctx)).toBe(false);
    expect(usableFor("match_cite", confirmed(), ctx)).toBe(false);
    expect(usableFor("build", confirmed(), ctx)).toBe(true);
  });

  it("不展示但可用于推荐：owner 受众 + match_rank", () => {
    const f = confirmed({ audience: "owner", aiUse: ["build", "match_rank"] });
    const ctx = { matchConsent: true, eventId: EVENT_A };
    expect(usableFor("match_rank", f, ctx)).toBe(true);
    expect(canCite({ kind: "event", eventId: EVENT_A }, sameEvent, f, ctx)).toBe(false);
  });

  it("能看到但不用于推荐", () => {
    const f = confirmed({ aiUse: ["build"] });
    const ctx = { matchConsent: true, eventId: EVENT_A };
    expect(canSee({ kind: "anyone" }, sameEvent, f)).toBe(true);
    expect(usableFor("match_rank", f, ctx)).toBe(false);
  });

  it("活动 A 的内容不出现在活动 B 的上下文中", () => {
    const f = confirmed({ audience: "event", eventId: EVENT_A });
    expect(canSee({ kind: "event", eventId: EVENT_B }, sameEvent, f)).toBe(false);
    expect(canSee({ kind: "event", eventId: EVENT_A }, sameEvent, f)).toBe(true);
  });

  it("event 身份没有经过活动校验时降为 member", () => {
    const f = confirmed({ audience: "event" });
    const notShared = { sharedEvent: false };
    expect(canSee({ kind: "event", eventId: EVENT_A }, notShared, f)).toBe(false);
    expect(canSee({ kind: "event" }, sameEvent, f)).toBe(false);
  });
});
