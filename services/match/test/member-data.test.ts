import { randomUUID } from "node:crypto";
import type {
  InternalApi,
  PROFILE_INTERNAL,
  ProfileCandidate,
  ProfileData,
  ProfileFact,
  SIGNUP_INTERNAL,
} from "@jiaoji/schema";
import { expect, it, vi } from "vitest";
import { createMatchData } from "../src/member-data";

const event = randomUUID(),
  viewer = randomUUID(),
  target = randomUUID(),
  outside = randomUUID();
const title = {
  id: "f_22222222",
  role: "identity" as const,
  block: "cover",
  text: "虚构的声音设计师",
};
const rankOnly = {
  id: "f_33333333",
  role: "interest" as const,
  block: "interests",
  text: "只用于排序",
};
const citeOnly = { id: "f_44444444", role: "offer" as const, block: "offers", text: "未同意排序" };
const skill = {
  id: "f_55555555",
  role: "offer" as const,
  block: "offers",
  text: "可以剪辑演出录音",
};

function candidate(id: string): ProfileCandidate {
  return {
    user_id: id,
    pub_no: 3,
    rank: [rankOnly, title, skill],
    cite: [{ ...citeOnly, tags: ["无权用的标签"] }, title, { ...skill, tags: ["剪辑", "录音"] }],
  };
}

function pageFacts() {
  const person = (value: Pick<ProfileFact, "id" | "role" | "block" | "text">): ProfileFact => ({
    ...value,
    data: {},
    audience: "event",
    status: "confirmed",
    source: { kind: "user_edit" },
    aiUse: ["build"],
    eventId: null,
    rev: 1,
  });
  return [
    person(title),
    person(skill),
    person(citeOnly),
    { ...person(rankOnly), audience: "owner" as const },
    person({ id: "f_66666666", role: "seek", block: "seeking", text: "私密的本场需要" }),
    {
      ...person({ id: "f_77777777", role: "identity", block: "about", text: "另一场的内容" }),
      eventId: randomUUID(),
    },
  ];
}
function page(): ProfileData {
  const facts = pageFacts();
  const blocks = facts.map((f, i) => ({
    id: "b_22222" + (i + 2),
    type: f.block,
    factIds: [f.id],
    props: {},
    hidden: false,
    userLocked: false,
  }));
  blocks.push({
    id: "b_222228",
    type: "contact",
    factIds: [],
    props: {},
    hidden: false,
    userLocked: false,
  });
  return {
    schemaVersion: 2,
    owner: { displayName: "虚构乙", handle: "test-b" },
    scope: "global",
    meta: { publishedNo: 3, view: "event" },
    layout: {
      template: "manual",
      theme: { name: "default", accent: "#5b3df5", cover: "grid" },
      blocks,
    },
    facts,
  };
}

type Roster = Awaited<ReturnType<InternalApi<typeof SIGNUP_INTERNAL>["roster"]>>["members"];
type Evidence = InternalApi<typeof PROFILE_INTERNAL>["matchEvidence"];
function access() {
  const seats: Roster = [
    { id: viewer, role: "organizer", admission_id: randomUUID() },
    { id: target, role: "member", admission_id: randomUUID() },
  ];
  const state = {
    published: true,
    consented: true,
    other: candidate(target) as ProfileCandidate | null,
  };
  const roster = vi.fn(async ({ event_id }: { event_id: string }) => ({
    members: event_id === event ? structuredClone(seats) : [],
  }));
  const matchEvidence = vi.fn<Evidence>(async ({ ids }) => {
    const people = [candidate(viewer), state.other, candidate(outside)].filter(
      (item): item is ProfileCandidate => item !== null,
    );
    return {
      viewer_published: state.published,
      viewer_consented: state.consented,
      people: structuredClone(
        people.filter((p) => ids.includes(p.user_id) || p.user_id === outside),
      ),
    };
  });
  const matchPage = vi.fn(async () => ({ page: page() }));
  const identity = {
    cards: async ({ ids }: { ids: string[] }) => ({
      cards: ids.map((id) => ({
        id,
        status: "active",
        displayName: id === target ? "虚构乙" : "虚构甲",
        handle: null,
        avatarUpdatedAt: null,
      })),
    }),
  };
  return { seats, state, roster, matchEvidence, matchPage, identity };
}

function fixture() {
  const auth = access();
  const project = {
    id: randomUUID(),
    title: "街区声音地图",
    summary: "录制小巷环境声",
    team_name: null,
    members: [viewer, target],
  };
  const projects = vi.fn(async () => ({ items: [project] }));
  const pool = vi.fn(async () => ({ ids: [target] }));
  const api = createMatchData({
    identity: auth.identity,
    signups: { roster: auth.roster },
    profiles: { matchEvidence: auth.matchEvidence, matchPage: auth.matchPage },
    activities: { projects, pool },
  });
  return {
    ...auth,
    projects,
    pool,
    api,
    own: () => api.ownCard(event, viewer),
    members: () => api.members(event, viewer),
    card: () => api.card(event, viewer, target),
    full: () => api.profile(event, viewer, target, "full"),
  };
}

it("已发布的在场主办人能读，卡片只含排序和引用都获准的同版事实，项目保留团队署名", async () => {
  const f = fixture(),
    cards = await f.members();
  expect(cards.map((c) => c.userId)).toEqual([target]);
  expect(cards[0]).toEqual(await f.card());
  expect(cards[0]?.facts.slice(0, 2)).toEqual([title, skill]);
  expect(cards[0]?.facts[2]?.text).toBe(
    "在本场活动提交的项目《街区声音地图》（2 人一起做）：录制小巷环境声",
  );
  expect(f.matchEvidence).toHaveBeenCalledWith({
    event_id: event,
    viewer_id: viewer,
    ids: [target],
  });
  const own = await f.own();
  expect(own?.facts.slice(0, 2)).toEqual([title, skill]);
  expect(JSON.stringify([own, cards])).not.toMatch(/只用于排序|未同意排序|无权用的标签/);
  expect(await f.api.pool(event, "no_team")).toEqual([target]);
  expect(f.pool).toHaveBeenCalledWith({ event_id: event, scope: "no_team" });
});

it("完整主页遵守人能看见的范围，简介不带多余段落，读卡不触发整页读取", async () => {
  const f = fixture();
  const brief = await f.api.profile(event, viewer, target, "none");
  expect(brief).toEqual({
    id: target,
    name: "虚构乙",
    tagline: title.text,
    tags: ["剪辑", "录音"],
  });
  expect(f.matchPage).not.toHaveBeenCalled();
  const full = await f.full();
  expect(f.matchPage).toHaveBeenCalledWith({
    event_id: event,
    viewer_id: viewer,
    user_id: target,
    pub_no: 3,
  });
  expect(full?.page?.facts.map((t) => t.text)).toEqual([title.text, skill.text, citeOnly.text]);
  expect(full?.page?.layout.blocks.map((t) => t.type)).not.toContain("contact");
  expect(JSON.stringify(full)).not.toMatch(/只用于排序|另一场|本场需要|seeking|user_edit/);
  expect(
    (await f.api.profile(event, viewer, target, "about"))?.page?.facts.map((t) => t.text),
  ).toEqual([title.text]);
});

it("本人关闭被推荐后仍可看别人，自己的卡不再带任何事实或项目", async () => {
  const f = fixture();
  f.state.consented = false;
  expect(await f.own()).toEqual({ userId: viewer, eventId: event, facts: [] });
  expect((await f.full())?.id).toBe(target);
  expect(await f.members()).toHaveLength(1);
});

it("未发布或已撤回时，本人、列表、单人、完整主页都不给，不能借项目补位", async () => {
  const f = fixture();
  f.state.published = false;
  expect(await f.own()).toBeNull();
  expect(await f.members()).toEqual([]);
  expect(await f.card()).toBeNull();
  expect(await f.full()).toBeNull();
  expect(f.matchPage).not.toHaveBeenCalled();
  expect(f.projects).not.toHaveBeenCalled();
});

it("没有当前入场标识、已退出、跨场和伪造的额外账号都读不到", async () => {
  const f = fixture();
  expect(await f.api.members(randomUUID(), viewer)).toEqual([]);
  expect(await f.api.card(event, viewer, outside)).toBeNull();
  expect(await f.api.card(event, viewer, "")).toBeNull();
  delete f.seats[1]!.admission_id;
  expect(await f.card()).toBeNull();
  expect(await f.members()).toEqual([]);
  f.seats.splice(0, 1);
  expect(await f.full()).toBeNull();
  expect(await f.own()).toBeNull();
  expect(f.matchPage).not.toHaveBeenCalled();
});

it("候选撤回授权、没有可同时使用的事实或相同编号正文不一致，均不靠项目补位", async () => {
  const f = fixture();
  for (const other of [
    null,
    { ...candidate(target), rank: [rankOnly] },
    { ...candidate(target), rank: [{ ...title, text: "不同修订" }] },
  ]) {
    f.state.other = other;
    expect(await f.card()).toBeNull();
    expect(await f.members()).toEqual([]);
    expect(await f.full()).toBeNull();
  }
  expect(f.matchPage).not.toHaveBeenCalled();
});

it("取完整页期间发布版本、阅读权限、本人入场或对方入场改变都让旧页失效", async () => {
  for (const change of ["viewer", "target", "withdraw", "consent", "new-version", "wrong-page"]) {
    const f = fixture();
    f.matchPage.mockImplementationOnce(async () => {
      if (change === "viewer") f.seats[0]!.admission_id = randomUUID();
      if (change === "target") f.seats[1]!.admission_id = randomUUID();
      if (change === "withdraw") f.state.published = false;
      if (change === "consent") f.state.other = null;
      if (change === "new-version") f.state.other!.pub_no++;
      const returned = page();
      if (change === "wrong-page") returned.meta.publishedNo = 2;
      return { page: returned };
    });
    expect(await f.full(), change).toBeNull();
  }
});

it("读取项目期间候选退出重入、读者被移出均不返回在途旧卡", async () => {
  const f = fixture();
  f.projects.mockImplementationOnce(async () => {
    f.seats[1]!.admission_id = randomUUID();
    return { items: [] };
  });
  expect(await f.members()).toEqual([]);
  f.projects.mockImplementationOnce(async () => {
    f.seats.length = 0;
    return { items: [] };
  });
  expect(await f.card()).toBeNull();
});

it("临时错误不展示未核实的结果，也不回传可能夹带私密事实的原错误", async () => {
  const f = fixture();
  f.matchEvidence.mockRejectedValueOnce(Error("虚构私密内容"));
  await expect(f.members()).rejects.toMatchObject({ code: "unavailable" });
  f.matchPage.mockRejectedValueOnce(Error("虚构私密内容"));
  await expect(f.full()).rejects.not.toThrow("虚构私密内容");
});

it("页面返回前收紧了其中一个栏目的权限，发布号未变也不转发之前的页面", async () => {
  const f = fixture();
  f.matchPage.mockImplementationOnce(async () => {
    f.state.other!.cite = [title];
    return { page: page() };
  });
  expect(await f.full()).toBeNull();
  expect((await f.card())?.facts.map((t) => t.text)).not.toContain(skill.text);
});

it("关闭被推荐的已发布读者也须核实入场，没有匹配事实不能放宽这一步", async () => {
  const f = fixture();
  f.matchEvidence.mockImplementationOnce(async () => {
    f.seats[0]!.admission_id = randomUUID();
    return { viewer_published: true, viewer_consented: false, people: [] };
  });
  expect(await f.own()).toBeNull();
});

it("详情和简卡沿用发布时确认的名字，含同发布号的草稿和本人界面一律拒绝", async () => {
  const f = fixture();
  const release = page();
  release.owner.displayName = "发布快照";
  f.matchPage.mockResolvedValue({ page: release });
  expect((await f.full())?.name).toBe("发布快照");
  expect((await f.api.profile(event, viewer, target, "about"))?.name).toBe("发布快照");
  release.meta.draftVersion = 24;
  expect(await f.full()).toBeNull();
  release.meta = { publishedNo: 3, view: "owner" };
  expect(await f.full()).toBeNull();
});

it("个人链接、社交账号和私加的联系方式不能进入会话给模型的事实", async () => {
  const f = fixture();
  const profile = f.state.other!;
  const extras = [
    { id: "f_88888888", text: "小红书号：mock_only", block: "about", role: "identity" as const },
    { id: "f_99999999", text: "随时私聊", block: "links", role: "link" as const },
    { id: "f_AAAAAAAA", text: "添加微信号：demo_only", block: "offers", role: "offer" as const },
  ];
  profile.rank.push(...extras);
  profile.cite.push(...extras);
  const card = await f.card();
  expect(card?.facts).toContainEqual(skill);
  expect(JSON.stringify(card)).not.toMatch(/mock_only|随时私聊|demo_only/);
});
