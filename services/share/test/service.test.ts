import { expect, it, vi } from "vitest";
import { EMPTY_EVENT_INFO, resolveEventSettings, type Membership } from "@jiaoji/schema";
import { createShareService } from "../src/service";

const id = "82c4ef64-0c13-4a8f-a000-85036e0bd118";
const code = "AB2345";

function invitation(overrides: Partial<Membership>) {
  const { events, counts } = fixture();
  const member: Membership = {
    event_id: id,
    role: "member",
    state: "active",
    joined_at: null,
    duties: ["admin"],
    ...overrides,
  };
  const invite = {
    id,
    code,
    info: EMPTY_EVENT_INFO,
    settings: resolveEventSettings(null),
    announcement: "",
    join_policy: "open",
    registration: "open",
    join_deadline: null,
    people_visibility: "organizer",
  } as const;
  const membership = vi.fn(async () => ({ member }));
  const service = createShareService({
    events: { ...events, invite: async () => ({ invite }) },
    signups: { counts, membership },
  });
  return { service, membership };
}

function fixture() {
  const counts = vi.fn(async () => ({ items: [] }));
  const membership = vi.fn(async () => ({ member: null }));
  const events = {
    invite: async () => ({ invite: null }),
    poster: vi.fn(),
    readPoster: vi.fn(),
    setPoster: vi.fn(),
  };
  const service = createShareService({ events, signups: { counts, membership } });
  return { service, counts, membership, events };
}
it("失效邀请不再查询报名或人数", async () => {
  const { service, counts, membership } = fixture();
  await expect(service.publicByCode("expired", "visitor")).rejects.toThrow("邀请码无效");
  expect(counts).not.toHaveBeenCalled();
  expect(membership).not.toHaveBeenCalled();
});
it("图片服务没开通时不改已保存的海报", async () => {
  const { service, events } = fixture();
  await expect(service.replacePoster("主办方", "展览")).rejects.toThrow("图片存储暂不可用");
  expect(events.setPoster).not.toHaveBeenCalled();
});

it("邀请页仅创建者是 organizer，兼任管理员仍保留本人的参加者身份", async () => {
  const { service } = invitation({});
  const admin = await service.publicByCode(code, "visitor");
  expect(admin.viewer).toEqual({
    event_id: id,
    role: "member",
    duties: ["admin"],
    state: "active",
  });
  const creator = invitation({ role: "organizer", duties: [] });
  expect((await creator.service.publicByCode(code, "host")).viewer?.role).toBe("organizer");
});

it.each(["pending", "removed", "left"])("状态为 %s 不泄露主办职责与活动编号", async (state) => {
  const { service, membership } = invitation({ state });
  expect((await service.publicByCode(code, null)).viewer).toBeNull();
  expect(membership).not.toHaveBeenCalled();
  expect((await service.publicByCode(code, "visitor")).viewer).toEqual({
    event_id: null,
    role: "member",
    duties: [],
    state,
  });
});

it("报名记录与邀请码不属于同一场时不返回身份", async () => {
  const { service } = invitation({ event_id: "82c4ef64-0c13-4a8f-a000-85036e0bd119" });
  await expect(service.publicByCode(code, "visitor")).rejects.toThrow("活动不存在");
});
