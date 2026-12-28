import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import {
  ProfileData,
  newFactId,
  newBlockId,
  type ProfileFact,
  type OwnNeeds,
} from "@jiaoji/schema";
import { memberNeeds, projectTier, readTier, type Tier } from "../src/views/projection";

const eventId = randomUUID();
const owner = { handle: "paper-boat", displayName: "苏楠" };
const version = 7;
const target = (tier: Tier) => ({ ...owner, version, tier, eventId });
const line = "给城市做步行地图";
const needed = "会给户外装置供电的伙伴";
const contact = "private@example.test";

function fact(block: string, role: ProfileFact["role"], text: string, data: ProfileFact["data"]) {
  return {
    id: newFactId(),
    block,
    role,
    text,
    data,
    status: "confirmed",
    source: { kind: "withheld" },
  };
}

const facts = [
  fact("cover", "identity", line, { headline: line }),
  fact("about", "identity", "硬件设计师", { kind: "info", label: "身份", value: "硬件设计师" }),
  fact("projects", "evidence", "河岸导览", { title: "河岸导览", note: "沿河六处无障碍出入口" }),
  fact("offers", "offer", "焊接原型", { title: "焊接原型" }),
  fact("links", "link", "公开社交账号", {
    title: "公开社交账号",
    href: "https://example.test/june",
  }),
  {
    ...fact("interests", "interest", "当场兴趣", { title: "当场兴趣" }),
    audience: "event",
    eventId,
  },
  { ...fact("interests", "interest", "已隐藏", { title: "已隐藏" }), hidden: true },
  { ...fact("offers", "offer", "待核对", { title: "待核对" }), status: "draft" },
  { ...fact("offers", "offer", "已撤回", { title: "已撤回" }), status: "withdrawn" },
  { ...fact("offers", "offer", "其他活动", { title: "其他活动" }), eventId: randomUUID() },
  { ...fact("about", "identity", contact, { kind: "bio", text: contact }), audience: "owner" },
  fact("seeking", "seek", "旧版需要", { title: "旧版需要" }),
];
const profile = (view: "event" | "anyone" | "owner") =>
  ProfileData.parse({
    owner,
    schemaVersion: 2,
    facts,
    layout: {
      template: "manual",
      blocks: [
        ...facts.map((row) => ({
          type: row.block,
          id: newBlockId(),
          factIds: [row.id],
          hidden: "hidden" in row && row.hidden,
        })),
        { type: "contact", id: newBlockId(), props: { headline: "独立联系入口" } },
      ],
    },
    meta: { draftVersion: version, view },
  });
const active = {
  id: randomUUID(),
  version: 1,
  text: needed,
  category: null,
  visibility: "members" as const,
  status: "active" as const,
  expires_at: null,
};
const needs: OwnNeeds = {
  writable: true,
  default_visibility: "members",
  items: [
    active,
    { ...active, visibility: "recommendation_only", text: "只给推荐" },
    { ...active, status: "stopped", text: "已停止" },
    { ...active, status: "expired", text: "已过期" },
    { ...active, expires_at: "2024-06-21T15:00:00Z", text: "已经截止" },
  ],
};

afterEach(() => vi.unstubAllGlobals());

it("同一个人的四种展示仅使用相应级别的已确认内容", () => {
  const event = profile("event");
  const members = memberNeeds(needs);
  const brief = projectTier(target("brief"), event, members);
  const card = projectTier(target("card"), event, members);
  const full = projectTier(target("manual"), event, members);
  const share = projectTier(target("share"), profile("anyone"), members);
  expect(brief).toEqual({
    tier: "brief",
    name: owner.displayName,
    tagline: line,
    avatar: undefined,
  });
  expect(card).toMatchObject({
    tier: "card",
    name: owner.displayName,
    card: {
      tagline: line,
      identity: ["硬件设计师"],
      work: ["河岸导览：沿河六处无障碍出入口"],
      offers: ["焊接原型"],
      needs: [needed],
    },
  });
  expect(JSON.stringify([brief, card])).not.toMatch(/公开社交账号|example\.test/);
  expect(JSON.stringify(brief)).not.toContain("当场兴趣");
  expect(card).toMatchObject({ card: { interests: [{ title: "当场兴趣" }] } });
  expect(JSON.stringify(full)).toContain("公开社交账号");
  expect(JSON.stringify(full)).toContain("当场兴趣");
  expect(JSON.stringify(full)).toContain(needed);
  expect(full).toMatchObject({ tier: "manual", eventId, needs: [needed] });
  expect(JSON.stringify(share)).toContain("公开社交账号");
  expect(JSON.stringify(share)).not.toContain("当场兴趣");
  expect(JSON.stringify(share)).not.toContain(needed);
  for (const data of [brief, card, full, share]) {
    const visible = JSON.stringify(data);
    expect(visible).not.toContain(contact);
    expect(visible).not.toMatch(/已隐藏|待核对|已撤回|其他活动|旧版需要|独立联系入口|只给推荐/);
  }
});

it("本场结束、提前截止、只给推荐或已停止的需要均不展示", () => {
  expect(memberNeeds(needs, Date.parse("2024-06-21T15:00:00Z"))).toEqual([needed]);
  expect(memberNeeds({ ...needs, writable: false })).toEqual([]);
});

it("称呼、自述和本场需要中夹带的联系方式都不用于卡片", () => {
  const page = profile("event");
  page.owner.displayName = contact;
  page.facts.find((fact) => fact.block === "cover")!.data.headline = "微信号 examplework";
  const hidden = [contact, "https://example.test/june", "小红书号 mapcrew"];
  for (const tier of ["brief", "card"] as const) {
    const card = projectTier({ ...target(tier), displayName: contact }, page, hidden);
    expect(card).toMatchObject({ name: "交集成员" });
    expect(JSON.stringify(card)).not.toMatch(/example|mapcrew/);
  }
});

it("通用画像只按公开内容演示，不带任何场次需要", () => {
  const shown = projectTier({ ...target("manual"), eventId: undefined }, profile("anyone"), [
    needed,
  ]);
  expect(shown).toMatchObject({ tier: "manual", needs: [] });
  expect(JSON.stringify(shown)).not.toMatch(/当场兴趣|供电/);
});

it("即使预览响应夹带报名表、联系方式或账户附加信息，也不加入任何一档正文", () => {
  for (const tier of ["brief", "card", "manual", "share"] as const) {
    const current = profile(tier === "share" ? "anyone" : "event");
    const mixed = {
      ...current,
      owner: { ...owner, email: contact },
      contacts: [{ kind: "email", value: contact }],
      registration: { size: "只给主办方的尺码" },
    };
    const shown = JSON.stringify(projectTier(target(tier), mixed));
    expect(shown).not.toContain(contact);
    expect(shown).not.toContain("只给主办方");
  }
});

it("本人草稿不能替代其他视角，账号、活动或版本不一致时拒绝混用", () => {
  const shown = profile("event");
  expect(() => projectTier(target("manual"), profile("owner"))).toThrow();
  expect(() => projectTier(target("share"), shown)).toThrow();
  expect(() => projectTier({ ...target("brief"), handle: "different" }, shown)).toThrow();
  expect(() => projectTier({ ...target("card"), version: version + 1 }, shown)).toThrow();
  expect(() =>
    projectTier(target("manual"), { ...shown, scope: "event:" + randomUUID() }),
  ).toThrow();
});

it("只在普通卡片和完整画像时读本场需要，分享版不携带活动编号", async () => {
  const request = vi.fn(async (path: string, _init: RequestInit) => {
    if (path.endsWith("/needs")) return Response.json(needs);
    const viewer = path.includes("view=event") ? "event" : "anyone";
    return Response.json({ profile: profile(viewer), viewer, version: "draft" });
  });
  vi.stubGlobal("fetch", request);
  const signal = new AbortController().signal;
  for (const tier of ["brief", "card", "manual", "share"] as const) {
    const result = await readTier(target(tier), signal);
    expect(result.tier).toBe(tier);
    expect(JSON.stringify(result)).not.toContain("只给推荐");
  }
  const event = "/api/me/profile/preview?view=event&version=draft&event_id=" + eventId;
  const search = "/api/match/events/" + eventId + "/needs";
  expect(request.mock.calls.map(([path]) => path)).toEqual([
    event,
    event,
    search,
    event,
    search,
    "/api/me/profile/preview?view=anyone&version=draft",
  ]);
  for (const [, info] of request.mock.calls) {
    expect(info.body).toBeUndefined();
    expect(info.signal).toBeInstanceOf(AbortSignal);
    expect(info.method).toBe("GET");
  }
});

it("简卡标签需要允许匹配和引用，且原文确实提过，按顺序去重取三个", () => {
  const page = profile("event");
  function add(tags: string[], text: string, aiUse: ProfileFact["aiUse"], hidden = false) {
    const row = fact("about", "identity", text, { kind: "tags", tags });
    page.facts.push({ ...row, aiUse } as ProfileFact);
    page.layout.blocks.push({
      type: "about",
      id: newBlockId(),
      factIds: [row.id],
      hidden,
      props: {},
      userLocked: false,
    });
  }
  add(["只允许排序"], "只允许排序", ["match_rank"]);
  add(["只允许引用"], "只允许引用", ["match_cite"]);
  add(["隐藏掉"], "隐藏掉", ["match_rank", "match_cite"], true);
  add(
    ["步行", "步行", "未提到", "地图", "小红书：paper", "导览", "超出的"],
    "步行 地图 小红书：paper 导览 超出的",
    ["match_rank", "match_cite"],
  );
  const shown = projectTier(target("brief"), page);
  expect(shown).toMatchObject({ tags: ["步行", "地图", "导览"] });
  expect(JSON.stringify(shown)).not.toMatch(/隐藏掉|只允许|未提到|paper|超出的/);
});
