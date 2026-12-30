import { randomUUID } from "node:crypto";
import { PlanetPeople, planetPath } from "@jiaoji/schema";
import { createApp } from "@jiaoji/server";
import { expect, it, vi } from "vitest";
import { createExposureLimits } from "../src/exposure-redis";
import { createDiscoveryModule } from "../src/discovery/routes";
import { recorded } from "./fixtures/recorded";

function preferences() {
  const settings = { quiet: false, zero: false, paused: false, missing: false };
  const redis = {
    eval: vi.fn(),
    mGet: vi.fn(async (keys: string[]) => {
      if (settings.missing) throw new Error("不可用");
      return keys.map((key) =>
        key.includes(":quiet:")
          ? settings.quiet
            ? "1"
            : null
          : key.includes(":limit:")
            ? settings.zero
              ? "0"
              : "1"
            : "1",
      );
    }),
  };
  const limits = createExposureLimits(redis, {
    pendingIntroductions: async ({ user_ids }) => ({
      items: user_ids.map((user_id) => ({ user_id, count: settings.paused ? 20 : 0 })),
    }),
  });
  return { settings, redis, reviewExposure: limits.review };
}

function fixture() {
  const state = recorded();
  const { s, policy, sources, service } = state;
  const access = { visibility: "members", manager: false, active: true, inactive: "" };
  const { settings, redis, reviewExposure } = preferences();
  Object.assign(policy, { reviewExposure });
  sources.events.gates.mockImplementation(async () => ({
    events: [
      {
        id: s.eventId,
        status: "published",
        people_visibility: access.visibility,
        ends_at: s.ended ? s.at.toISOString() : null,
      },
    ],
  }));
  policy.sources.signups.membership = async () => ({
    member: {
      event_id: s.eventId,
      role: "member",
      duties: access.manager ? ["admin"] : ["staff"],
      state: access.active ? "active" : "removed",
      joined_at: null,
    },
  });
  const cards = sources.identity.cards.getMockImplementation()!;
  sources.identity.cards.mockImplementation(async (query) => ({
    cards: (await cards(query)).cards.map((card) =>
      card.id === access.inactive ? { ...card, status: "deleted" } : card,
    ),
  }));
  const load = (review?: string[]) => service.planet(s.actor, s.eventId, review);
  return { ...state, access, load, redis, settings };
}

it("本场成员只交付同场姓名、头像和可复核的推荐号，不读取候选人的联系方式", async () => {
  const { load, s, policy, claim, rows, save } = fixture();
  const page = policy.sources.profiles.matchPage;
  const src = "/api/profiles/qiaomu/media/" + randomUUID() + "?event_id=" + s.eventId;
  policy.sources.profiles.matchPage = async (query) => {
    const data = await page(query);
    data.page!.owner = { ...data.page!.owner, handle: "qiaomu", avatar: { src, alt: "不转发" } };
    return data;
  };
  const first = await load();
  const key = rows[0]!.recommendationId;
  expect(first).toEqual({
    event_id: s.eventId,
    visible: true,
    paused: false,
    items: [
      { id: s.target, recommendation_id: key, display_name: "乔木", avatar: { src, alt: "" } },
    ],
  });
  expect(await load([key])).toEqual(first);
  expect(await load([randomUUID()])).toMatchObject({ items: [] });
  expect(claim).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledTimes(1);
  expect(claim).toHaveBeenCalledWith(expect.objectContaining({ surface: "discover", limit: 24 }));
});

it("只有管理员和创建者能看未公开的名单，普通工作人员看不到，未知设置不放行", async () => {
  const { load, access, claim, policy, save } = fixture();
  access.visibility = "organizer";
  expect(await load()).toMatchObject({ visible: false, items: [] });
  expect(claim).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
  access.manager = true;
  expect((await load()).items).toHaveLength(1);
  access.active = false;
  await expect(load()).rejects.toMatchObject({ code: "conflict" });
  const membership = policy.sources.signups.membership!;
  access.active = true;
  access.manager = false;
  policy.sources.signups.membership = async (input) => ({
    member: { ...(await membership(input)).member!, role: "organizer" },
  });
  expect((await load()).items).toHaveLength(1);
  access.visibility = "unknown";
  await expect(load()).rejects.toMatchObject({ code: "unavailable" });
});

it("公开名单也需要入场、有效账号和本人已发布，结束后不再下发名单", async () => {
  const { load, s, access, claim } = fixture();
  access.visibility = "public";
  access.inactive = s.actor;
  await expect(load()).rejects.toMatchObject({ code: "forbidden" });
  access.inactive = s.target;
  expect((await load()).items).toEqual([]);
  access.inactive = "";
  s.published = false;
  await expect(load()).rejects.toMatchObject({ code: "forbidden" });
  s.published = true;
  s.ended = true;
  await expect(load()).rejects.toMatchObject({ code: "conflict" });
  s.ended = false;
  s.members.shift();
  await expect(load()).rejects.toMatchObject({ code: "forbidden" });
  expect(claim).not.toHaveBeenCalled();
});

it.each(["名单关闭", "对方注销", "退出重入", "撤回推荐", "撤回发布"])(
  "读取头像期间%s，名单内容与推荐日志同时收回",
  async (change) => {
    const { load, access, s, policy, save } = fixture();
    const page = policy.sources.profiles.matchPage;
    policy.sources.profiles.matchPage = async (query) => {
      if (change === "名单关闭") access.visibility = "organizer";
      if (change === "对方注销") access.inactive = s.target;
      if (change === "退出重入") s.members[1]!.admission_id = randomUUID();
      if (change === "撤回推荐") s.people = [s.me];
      if (change === "撤回发布") return { page: null };
      return page(query);
    };
    expect(await load()).toMatchObject({ visible: change !== "名单关闭", items: [] });
    expect(save).not.toHaveBeenCalled();
  },
);

it.each([
  "本人入场变化",
  "对方入场变化",
  "授权变化",
  "发布变化",
  "读者变化",
  "场次变化",
  "名单关闭",
])("复核时%s，不能回放姓名或头像，也不记新曝光", async (change) => {
  const { load, access, s, claim, rows } = fixture();
  const key = (await load()).items[0]!.recommendation_id;
  if (change === "本人入场变化") s.members[0]!.admission_id = randomUUID();
  if (change === "对方入场变化") s.members[1]!.admission_id = randomUUID();
  if (change === "授权变化") s.other.consent_revision = "b".repeat(64);
  if (change === "发布变化") s.other.pub_no += 1;
  if (change === "读者变化") rows[0]!.viewerId = randomUUID();
  if (change === "场次变化") rows[0]!.eventId = randomUUID();
  if (change === "名单关闭") access.visibility = "organizer";
  expect((await load([key])).items).toEqual([]);
  expect(claim).toHaveBeenCalledTimes(1);
});

it("按成员编号去重，重复昵称不合并，最多展示 24 位", async () => {
  const { load, s, save } = fixture();
  for (let i = 0; i < 28; i++) {
    const id = randomUUID();
    s.members.push({ id, role: "member", admission_id: randomUUID() });
    s.people.push({ ...s.other, user_id: id });
    s.needs.set(id, s.needs.get(s.target)!);
  }
  const { items } = await load();
  expect(items).toHaveLength(24);
  expect(new Set(items.map((p) => p.id)).size).toBe(24);
  expect(new Set(items.map((p) => p.display_name)).size).toBe(1);
  expect(save).toHaveBeenCalledTimes(1);
});

it("无可见成员与暂停推荐分别返回空名单，不能回退到全部报名者", async () => {
  const { load, claim, s } = fixture();
  claim.mockResolvedValueOnce({ ids: [], unavailable: true });
  expect(await load()).toMatchObject({ visible: true, paused: true, items: [] });
  s.people = [s.me];
  expect(await load()).toMatchObject({ visible: true, paused: false, items: [] });
});

it.each(["quiet", "zero", "paused"] as const)(
  "交付后候选人切换 %s 立即停用此号，不扣第二次曝光",
  async (kind) => {
    const { load, s, service, settings, redis, claim } = fixture();
    const key = (await load()).items[0]!.recommendation_id;
    const valid = () =>
      service.source({
        user_id: s.actor,
        event_id: s.eventId,
        target_id: s.target,
        recommendation_id: key,
      });
    expect(await valid()).toMatchObject({ available: true, proof: expect.any(Object) });
    settings[kind] = true;
    expect((await load([key])).items).toEqual([]);
    expect(await valid()).toEqual({ available: false, proof: null });
    expect(redis.eval).not.toHaveBeenCalled();
    expect(claim).toHaveBeenCalledTimes(1);
  },
);

it("额度服务失联不允许继续展示", async () => {
  const { load, settings, claim } = fixture();
  const key = (await load()).items[0]!.recommendation_id;
  settings.missing = true;
  await expect(load([key])).rejects.toMatchObject({ code: "unavailable" });
  expect(claim).toHaveBeenCalledTimes(1);
});

it("普通刷卡号不能在星球复核，名单收起不影响原刷卡号", async () => {
  const { access, load, discover, s, rows, service } = fixture();
  await discover();
  const normal = rows[0]!.recommendationId;
  expect((await load([normal])).items).toEqual([]);
  const star = (await load()).items[0]!.recommendation_id;
  const valid = (key: string) =>
    service.source({
      user_id: s.actor,
      event_id: s.eventId,
      target_id: s.target,
      recommendation_id: key,
    });
  expect(await valid(star)).toMatchObject({ available: true, proof: expect.any(Object) });
  access.visibility = "organizer";
  expect(await valid(star)).toEqual({ available: false, proof: null });
  expect(await valid(normal)).toMatchObject({ available: true, proof: expect.any(Object) });
  rows.shift();
  s.ended = true;
  expect((await discover()).items.some((item) => item.kind === "person")).toBe(false);
  access.visibility = "members";
  expect((await discover()).items.some((item) => item.kind === "person")).toBe(true);
});

it("星球遵守综合推荐跳过和已认识，不能以独立方向绕过", async () => {
  const { journal, discover, rows, load, s, claim } = fixture();
  await discover();
  const normal = rows[0]!.directionKey;
  vi.mocked(journal.excluded).mockImplementation(
    async (_, _event, key) => new Set(key === normal ? [s.target] : []),
  );
  expect((await load()).items).toEqual([]);
  expect(claim).toHaveBeenCalledTimes(1);
  vi.mocked(journal.excluded).mockResolvedValue(new Set([s.target]));
  expect((await load()).items).toEqual([]);
});

it("HTTP 入口须登录且禁止缓存，拒绝指定姓名、重复参数和超出范围的复核", async () => {
  const { service, s, claim } = fixture();
  const authenticate = async (r: Request) => (r.headers.has("Cookie") ? s.actor : null);
  const { app } = createApp([createDiscoveryModule(service, authenticate, "https://demo.invalid")]);
  const path = "/api" + planetPath(s.eventId);
  const send = (query: string) => app.request(path + query, { headers: { Cookie: "fictional" } });
  expect((await app.request(path)).status).toBe(401);
  const read = await send("");
  expect(read.headers.get("cache-control")).toBe("private, no-store");
  const first = PlanetPeople.parse(await read.json());
  const key = first.items[0]!.recommendation_id;
  const repeated = await send("?review=" + key);
  expect(PlanetPeople.parse(await repeated.json())).toEqual(first);
  for (const query of [
    "name=乔木",
    "review=",
    "review=x",
    "review=" + key + "&review=" + key,
    "review=" + key + "," + key.toUpperCase(),
    "review=" + Array.from({ length: 25 }, () => randomUUID()).join(","),
  ])
    expect((await send("?" + query)).status).toBe(400);
  expect(claim).toHaveBeenCalledTimes(1);
});

it.each(["关闭名单", "撤销管理职责"])(
  "星球复核曝光期间%s，即使仍开放找人也不能交付",
  async (change) => {
    const { s, load, access, policy, save } = fixture();
    if (change === "撤销管理职责") {
      access.visibility = "organizer";
      access.manager = true;
    }
    Object.assign(policy, {
      reviewExposure: async () => {
        access.manager = false;
        access.visibility = "organizer";
        return new Set([s.target]);
      },
    });
    expect(await load()).toMatchObject({ visible: false, items: [] });
    expect(save).not.toHaveBeenCalled();
  },
);

it("星球写日志时关闭名单，不把前面的名单带回客户端", async () => {
  const { load, access, save } = fixture();
  const write = save.getMockImplementation()!;
  save.mockImplementationOnce(async (rows) => {
    const saved = await write(rows);
    access.visibility = "organizer";
    return saved;
  });
  expect(await load()).toMatchObject({ visible: false, items: [] });
  expect(save).toHaveBeenCalledTimes(1);
});
