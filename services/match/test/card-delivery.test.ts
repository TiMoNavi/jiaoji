import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import {
  DiscoveryFeed,
  PersonDetail,
  ProfileData,
  matchPersonCard,
  matchCardText,
  matchGetPerson,
  type ProfileFact,
} from "@jiaoji/schema";
import { it, expect, vi, afterAll, beforeAll } from "vitest";
import { guarded } from "./fixtures/authorized-dialogue";
import { fact, needs } from "./fixtures/evidence-input";

let database: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  database = await createTestDb();
  db = database.db as unknown as Db;
}, 60_000);
afterAll(async () => {
  await database.pg.close();
});

function pageFacts() {
  const facts: ProfileFact[] = [];
  function add(role: ProfileFact["role"], block: string, text: string, data: ProfileFact["data"]) {
    facts.push({
      id: "f_" + String(facts.length + 2).repeat(8),
      role,
      block,
      text,
      data,
      audience: "event",
      status: "confirmed",
      source: { kind: "withheld" },
      aiUse: ["build", "match_rank", "match_cite"],
      eventId: null,
      rev: 1,
    });
  }
  add("identity", "cover", "做楼宇导航", { headline: "做楼宇导航" });
  add("identity", "about", "设计师", { kind: "info", label: "身份", value: "设计师" });
  add("identity", "about", "制图", { kind: "info", label: "会什么", value: "制图" });
  add("evidence", "projects", "室内导览", {
    title: "我做过的事",
    description: "室内导览",
    href: "https://example.invalid/proof",
  });
  add("offer", "offers", "校准室内定位", { title: "校准室内定位" });
  add("identity", "about", "社交账号", { kind: "info", label: "微博", value: "虚构账号" });
  add("offer", "offers", "联系我", { title: "私信小红书号：demo_only" });
  add("seek", "seeking", "旧意向", { title: "旧意向" });
  return facts;
}
function pageData(pub: number) {
  const facts = pageFacts();
  const blocks = [...new Set(facts.map((f) => f.block))].map((type, i) => ({
    id: "b_" + String(i + 2).repeat(6),
    type,
    factIds: facts.filter((f) => f.block === type).map((f) => f.id),
  }));
  const owner = {
    displayName: "发布名",
    handle: "fictional",
    avatar: { src: "/api/profiles/fictional/media/" + randomUUID(), alt: "虚构头像" },
  };
  return ProfileData.parse({
    schemaVersion: 2,
    owner,
    layout: { template: "manual", blocks },
    meta: { publishedNo: pub, view: "event" },
    facts,
  });
}

function fixture() {
  const demo = guarded(db);
  const { s, policy, data, app } = demo;
  const page = pageData(s.other.pub_no);
  const matchPage = vi.fn(async (): Promise<{ page: ProfileData | null }> => ({ page }));
  Object.assign(policy.sources.profiles, { matchPage });
  data.profile = async () => ({ id: s.target, name: "后台昵称", page });
  const member = vi.fn(async () => ({
    items: [{ id: randomUUID(), version: 1, text: "找空间设计伙伴", category: null }],
  }));
  Object.assign(policy.needs, { member });
  Object.assign(s.needs.get(s.target)!, { memberTexts: ["找空间设计伙伴"] });
  const grant = randomUUID();
  const incomingSource = vi.fn(async (): Promise<{ sender_id: string | null }> => ({
    sender_id: s.target,
  }));
  Object.assign(policy.sources, { contact: { incomingSource } });
  const base = "/api/match/people/" + s.target;
  const path = base + "?event_id=" + s.eventId;
  const request = () => app.request(path + "&grant_id=" + grant);
  return { ...demo, request, grant, base, path, page, matchPage, member, incomingSource };
}

const expected = {
  tagline: "做楼宇导航",
  identity: ["设计师"],
  work: ["室内导览"],
  offers: ["制图", "校准室内定位"],
  needs: ["找空间设计伙伴"],
};
function person(feed: DiscoveryFeed) {
  const row = DiscoveryFeed.parse(feed).items.find((item) => item.kind === "person");
  if (row?.kind !== "person") throw new Error("未找到测试人物");
  return row.person;
}

it("刷卡使用本人的同场发布版，和详情显示同一份可见需要，不夹带社交号、旧意向或其他页面字段", async () => {
  const f = fixture();
  const item = person(await f.discover());
  expect(item.display_name).toBe("发布名");
  expect(item.card).toMatchObject(expected);
  expect(item.card?.avatar?.src).toBe(f.page.owner.avatar?.src);
  expect(JSON.stringify(item)).not.toMatch(
    /虚构账号|demo_only|旧意向|example.invalid|后台昵称|乔木/,
  );
  expect(f.matchPage).toHaveBeenCalledWith({
    event_id: f.eventId,
    viewer_id: f.actor,
    user_id: f.target,
    pub_no: f.other.pub_no,
  });
  expect(f.member).not.toHaveBeenCalled();
  const res = await f.app.request(f.path + "&recommendation_id=" + item.recommendation_id);
  const detail = PersonDetail.parse(await res.json());
  expect(detail.card).toEqual(item.card);
  expect(f.member).toHaveBeenCalledWith(f.actor, f.eventId, f.target);
  expect(detail.brief.name).toBe(item.display_name);
  expect(detail.page?.facts.some((fact) => fact.block === "projects")).toBe(true);
  expect(detail.brief.reason).toBe(item.reason);
  expect(f.chat).not.toHaveBeenCalled();
});

it("本人同场草稿预览使用同一投影，但服务不交付失效或跨场的发布页", async () => {
  const f = fixture();
  const draft = { ...f.page, meta: { view: "event" as const, draftVersion: 99 } };
  expect(matchPersonCard(draft, [])).toMatchObject({ ...expected, needs: [] });
  for (const page of [
    null,
    draft,
    { ...f.page, scope: "event:" + randomUUID() },
    { ...f.page, meta: { ...f.page.meta, draftVersion: 12 } },
    { ...f.page, meta: { view: "event" as const, publishedNo: 99 } },
  ]) {
    f.matchPage.mockResolvedValue({ page });
    expect((await f.discover()).items.some((x) => x.kind === "person")).toBe(false);
  }
});

it("结束后只可回看既往推荐，不再取需要", async () => {
  const f = fixture();
  const first = person(await f.discover());
  f.s.ended = true;
  f.member.mockClear();
  const old = person(await f.discover());
  expect(old.card?.needs).toEqual([]);
  const reply = await f.app.request(f.path + "&recommendation_id=" + first.recommendation_id);
  expect(PersonDetail.parse(await reply.json()).card?.needs).toEqual([]);
  expect(f.member).not.toHaveBeenCalled();
});

it("来信只凭收件人自己的许可和当前可见事实解释，不访问寄件人的推荐记录", async () => {
  const f = fixture();
  const read = vi.spyOn(f.journal, "read");
  const res = await f.request();
  expect(res.status).toBe(200);
  expect(res.headers.get("Cache-Control")).toContain("no-store");
  const detail = PersonDetail.parse(await res.json());
  expect(detail.card).toMatchObject(expected);
  expect(detail.brief.reason).toContain("室内定位");
  expect(detail.brief.reason!.length).toBeLessThanOrEqual(30);
  expect(detail.brief.recommendation_id).toBeUndefined();
  expect(f.incomingSource).toHaveBeenCalledTimes(2);
  expect(f.incomingSource).toHaveBeenCalledWith({
    event_id: f.eventId,
    user_id: f.actor,
    grant_id: f.grant,
  });
  expect(read).not.toHaveBeenCalled();
  expect(f.chat).not.toHaveBeenCalled();
});

it("收件人没有需要时，来信按可引用的供给、经历、兴趣排序，不受返回顺序影响", async () => {
  const f = fixture();
  f.s.needs.clear();
  const hobby = fact("观测彗星", "interest");
  const work = fact("为校园导览绘制过分层路线图");
  const similar = fact("制作过图例样张");
  const offer = fact("可以帮忙校对地图", "offer");
  const long = fact("可以带你走访老城区的历史建筑并逐一介绍典故", "offer");
  const read = async (rank: typeof f.s.other.rank, cite = rank) => {
    f.s.other.rank = rank;
    f.s.other.cite = cite;
    const line = PersonDetail.parse(await (await f.request()).json()).brief.reason!;
    expect(line.length).toBeLessThanOrEqual(30);
    return line;
  };
  const expectedWork = await read([hobby, work]);
  expect(expectedWork).toContain(work.text);
  expect(await read([work, hobby])).toBe(expectedWork);
  expect(await read([work, similar])).toBe(await read([similar, work]));
  expect(await read([hobby, work, offer])).toContain(offer.text);
  expect(await read([long, hobby, work])).toBe(expectedWork);
  expect(await read([offer, hobby, work], [hobby, work])).toBe(expectedWork);
  expect(await read([offer, hobby, work], [hobby])).toContain(hobby.text);
});

it("没有匹配关系的来信不猜测原因，不截断大段经历，也不复述私密需要", async () => {
  const f = fixture();
  f.s.needs.clear();
  f.s.needs.set(f.target, needs("私密意向", true));
  const first = f.s.other.rank[0]!;
  const long = { ...first, text: "经历写得很长".repeat(40) };
  f.s.other.rank = [long];
  f.s.other.cite = [long];
  const detail = PersonDetail.parse(await (await f.request()).json());
  expect(detail.brief.reason).toContain("认识请求");
  expect(detail.brief.reason!.length).toBeLessThanOrEqual(30);
  expect(detail.brief.reason).not.toMatch(/经历写得很长|私密意向|想找|也需要/u);
  expect(f.chat).not.toHaveBeenCalled();
});

it("来信核验两次，不得串人、撤回后继续读取，或者未发布时打开", async () => {
  const f = fixture();
  f.incomingSource.mockResolvedValueOnce({ sender_id: randomUUID() });
  expect((await f.request()).status).toBe(404);
  f.incomingSource
    .mockResolvedValueOnce({ sender_id: f.target })
    .mockResolvedValueOnce({ sender_id: null });
  expect((await f.request()).status).toBe(404);
  f.s.published = false;
  expect((await f.request()).status).toBe(404);
});

it("来信不能混用对话、推荐编号或省略活动", async () => {
  const { base, path, grant, app, incomingSource } = fixture();
  const arg = "grant_id=" + grant;
  for (const bad of [
    base + "?" + arg,
    path + "&" + arg + "&" + arg,
    path + "&" + arg + "&conversation=" + randomUUID(),
    path + "&" + arg + "&recommendation_id=" + randomUUID(),
  ]) {
    expect((await app.request(bad)).status).toBe(400);
  }
  expect(incomingSource).not.toHaveBeenCalled();
});

it("预览和服务统一屏蔽联系方式，隐藏的栏目、未确认事实和无授权头像不拼到卡片", () => {
  const page = pageData(1);
  page.owner.avatar = { src: "https://example.invalid/avatar", alt: "社交账号" };
  page.layout.blocks.find((block) => block.type === "projects")!.hidden = true;
  page.facts.find((item) => item.text === "设计师")!.status = "draft";
  page.facts.find((item) => item.text === "制图")!.audience = "connected";
  const card = matchPersonCard(page, ["找愿意一起做地图的人", "微信号:only_mock", "QQ：123456789"]);
  expect(card).toEqual({
    tagline: "做楼宇导航",
    identity: [],
    work: [],
    offers: ["校准室内定位"],
    needs: ["找愿意一起做地图的人"],
  });
  const samples = [
    "小红书号：mock_only",
    "demo@example.invalid",
    "＋８６ １３８ ００００ ００００",
    "@only_mock",
    "微信:mock_only",
    "VX:mock_only",
    "GitHub:demo_only",
    "https://example.invalid/profile",
  ];
  for (const text of samples) expect(matchCardText(text)).toBe("");
  expect(matchCardText("我做过微信小程序")).toBe("我做过微信小程序");
});

it("同场来信和推荐混入私密意向时，不从反向命中透露任何细节", async () => {
  const f = fixture();
  const privateNeed = needs("把误差记录画成路线图", true);
  f.s.needs.set(f.target, privateNeed);
  f.member.mockResolvedValue({ items: [] });
  const item = person(await f.discover());
  expect(item.card?.needs).toEqual([]);
  expect(item.kind).toBe("help");
  const detail = PersonDetail.parse(await (await f.request()).json());
  expect(detail.card?.needs).toEqual([]);
  expect(detail.brief.reason).toContain("室内定位");
  expect(JSON.stringify([item, detail])).not.toMatch(/误差记录|路线图|对方也|私密|hasPrivate/);
});

it("结束、还未入场、读取时退出重进或下游不可用，不把之前的数据塞进新响应", async () => {
  const f = fixture();
  f.incomingSource.mockRejectedValueOnce(new Error("私密测试说明"));
  const error = await f.request();
  expect(error.status).toBe(503);
  expect(await error.text()).not.toContain("私密测试说明");
  f.member.mockImplementationOnce(async () => {
    f.s.members[1]!.admission_id = randomUUID();
    return { items: [] };
  });
  expect((await f.request()).status).toBe(404);
  f.s.ended = true;
  f.member.mockClear();
  const old = PersonDetail.parse(await (await f.request()).json());
  expect(old.card?.needs).toEqual([]);
  expect(f.member).not.toHaveBeenCalled();
  f.s.members.pop();
  expect((await f.request()).status).toBe(404);
});

it("对话只带头像、发布名、可引用简介和当前理由，详情仍能展开，模型输出契约丢弃页面和需要", async () => {
  const f = fixture();
  const published = {
    id: "f_22222222",
    text: "做楼宇导航",
    block: "cover",
    role: "identity" as const,
  };
  f.other.rank.push(published);
  f.other.cite.push(published);
  const first = (await f.browse()).people[0]!;
  expect(first).toMatchObject({
    name: "发布名",
    tagline: "做楼宇导航",
    page: { facts: [], owner: { avatar: { src: f.page.owner.avatar?.src } } },
  });
  expect(first.reason).toContain("室内定位");
  const [again] = await f.match.cards(f.owner, [f.target]);
  expect(JSON.stringify([first, again])).not.toMatch(
    /设计师|空间设计伙伴|社交账号|demo_only|旧意向|example.invalid|后台昵称/,
  );
  const detail = await f.match.getPerson(f.owner, f.target);
  expect(detail.card).toMatchObject(expected);
  expect(detail.page?.facts.map((fact) => fact.block)).toContain("projects");
  expect(JSON.stringify(matchGetPerson.output.parse(detail))).not.toMatch(
    /空间设计伙伴|社交账号|demo_only|旧意向|example.invalid|后台昵称/,
  );
});
it("预览里的经历、团队项目署名和学习中的工具保留原意，长列表需要不静默丢项", () => {
  const profile = pageData(1);
  const project = profile.facts.find((item) => item.block === "projects")!;
  project.data.contribution = "member";
  project.data.stage = "prototype";
  const add = (id: string, block: string, data: ProfileFact["data"]) => {
    const item = { ...project, id: "f_" + id.repeat(8), block, data };
    profile.facts.push(item);
    profile.layout.blocks.push({
      id: "b_" + id.repeat(6),
      type: block,
      factIds: [item.id],
      props: {},
      hidden: false,
      userLocked: false,
    });
  };
  add("A", "experience", {
    title: "制图志愿者",
    details: [["整理了", { emphasis: "无障碍入口" }]],
  });
  add("B", "stack", {
    group: "设计",
    items: [
      { name: "绘图工具", level: "learning" },
      { name: "图形编辑器", level: "strong" },
    ],
  });
  const needs = Array.from({ length: 13 }, (_, index) => "想聊的主题 " + index);
  const card = matchPersonCard(ProfileData.parse(profile), needs);
  expect(card.needs).toEqual(needs);
  expect(card.work).toContain("制图志愿者：整理了无障碍入口");
  expect(
    card.work.some(
      (item) => item.includes("室内导览") && item.includes("参与") && item.includes("原型"),
    ),
  ).toBe(true);
  expect(card.offers).toContain("图形编辑器");
  expect(card.offers).not.toContain("绘图工具");
});

it("本人草稿预览可见本人受控头像，不为公开契约放行本人或外站头像", () => {
  const profile = pageData(3);
  const src = "/api/me/profile/media/" + randomUUID();
  profile.owner.avatar = { src, alt: "成员头像" };
  expect(matchPersonCard(profile, []).avatar).toBeUndefined();
  profile.meta.draftVersion = 4;
  expect(matchPersonCard(profile, []).avatar?.src).toBe(src);
  profile.owner.avatar.src = "/api/avatars/fictional?v=12?v=demo";
  expect(matchPersonCard(profile, []).avatar).toBeUndefined();
});
