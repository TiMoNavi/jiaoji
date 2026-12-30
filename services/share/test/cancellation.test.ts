import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import {
  EMPTY_EVENT_INFO,
  PublicEvent,
  resolveEventSettings,
  type MemberState,
} from "@jiaoji/schema";
import { createShareService } from "../src/service";

const id = randomUUID();
const poster = randomUUID();
const code = "AB2345";
const cancelled = {
  id,
  code,
  status: "cancelled",
  cancellation: { at: "2031-05-11T12:00:00.000Z", reason: "请按原渠道办理退款" },
  info: { ...EMPTY_EVENT_INFO, title: "纸桥展", description: "仅限预约", location: "八号馆" },
  announcement: "从三楼进入",
  join_policy: "approval",
  registration: "closed",
  settings: resolveEventSettings({ poster_id: poster }),
  people_visibility: "public",
  join_deadline: null,
} as const;

function sample(state?: MemberState) {
  const member = state
    ? {
        state,
        event_id: id,
        joined_at: null,
        role: "member" as const,
        duties: ["admin"],
      }
    : null;
  const events = {
    invite: vi.fn().mockResolvedValue({ invite: cancelled }),
    poster: vi.fn(),
    readPoster: vi.fn(),
    setPoster: vi.fn(),
  };
  const signups = {
    membership: vi.fn(async () => ({ member })),
    counts: vi.fn(async () => ({ items: [] })),
  };
  const service = createShareService({ events, signups });
  return { events, signups, service };
}

it.each([undefined, "left", "removed", "pending", "waitlisted", "active"] as const)(
  "取消邀请按本人资格 %s 给出原因，不回传其他内容",
  async (state) => {
    const { service, signups } = sample(state);
    const result = await service.publicByCode(code, "visitor");
    const registered = state && ["pending", "waitlisted", "active"].includes(state);
    expect(PublicEvent.parse(result)).toEqual(result);
    expect(result.status).toBe("cancelled");
    expect(result.info.title).toBe(cancelled.info.title);
    expect(result.cancellation).toEqual(registered ? cancelled.cancellation : undefined);
    expect(result.viewer?.event_id ?? null).toBe(state === "active" ? id : null);
    expect(JSON.stringify(result)).not.toMatch(/八号馆|预约|三楼|admin/);
    expect(JSON.stringify(result)).not.toContain(poster);
    expect(signups.counts).not.toHaveBeenCalled();
  },
);

it("匿名打开已取消邀请不取人数和身份，旧海报不能继续读", async () => {
  const { service, signups } = sample("active");
  const result = await service.publicByCode(code, null);
  expect(result.viewer).toBeNull();
  expect(result.cancellation).toBeUndefined();
  expect(signups.membership).not.toHaveBeenCalled();
  expect(signups.counts).not.toHaveBeenCalled();
  await expect(service.poster(poster, { code })).rejects.toThrow("活动不存在");
});

it("读取人数时活动被取消，不能沿用旧场公告、海报或已退出人的旧资格", async () => {
  const { service, signups, events } = sample("left");
  events.invite.mockResolvedValueOnce({ invite: { ...cancelled, status: "published" } });
  signups.membership.mockResolvedValueOnce({
    member: { state: "active", role: "member", duties: [], event_id: id, joined_at: null },
  });
  const result = await service.publicByCode(code, "visitor");
  expect(result.status).toBe("cancelled");
  expect(JSON.stringify(result)).not.toMatch(/退款|八号馆|三楼/);
  expect(result.viewer).toBeNull();
});

it("候补仍是场外申请人，不带管理职责和场内编号", async () => {
  const { service, events } = sample("waitlisted");
  events.invite.mockResolvedValue({
    invite: { ...cancelled, status: "published", cancellation: undefined },
  });
  expect((await service.publicByCode(code, "visitor")).viewer).toEqual({
    role: "member",
    state: "waitlisted",
    duties: [],
    event_id: null,
  });
});
