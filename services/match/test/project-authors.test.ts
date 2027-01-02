import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createMatchData } from "../src/member-data";
import { MatchError } from "../src/service";
import { sessionKey } from "../src/service/sessions";
import { guarded } from "./fixtures/authorized-dialogue";
import { fact } from "./fixtures/evidence-input";
import { happening, query, scenes } from "./fixtures/match-context";

let memory: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => {
  memory = await createTestDb();
}, 60_000);
afterAll(() => memory.pg.close());

function exhibition() {
  const gate = guarded(memory.db as unknown as Db);
  const { s, policy, data, owner, match } = gate;
  s.event = { ...happening(scenes[3]!), id: s.eventId };
  const hobby = fact("我和朋友每周去练陶艺", "interest");
  s.other.rank = [hobby];
  s.other.cite = [hobby];
  s.needs.clear();
  const entry = {
    id: randomUUID(),
    title: "青瓷室内导览",
    summary: "标注展区的无障碍路线",
    team_name: "虚构的蓝色小组",
    members: [s.target],
  };
  const items = [entry];
  const projects = vi.fn(async ({ event_id }: { event_id: string }) => ({
    items: event_id === s.eventId ? items : [],
  }));
  Object.assign(policy.sources.activities, { projects });
  Object.assign(policy, {
    loadIntent: async (userId: string, conversationId: string, key: string) => {
      const state = await gate.sessions.get(sessionKey({ userId, conversationId }));
      return state.recommendationIntents?.[key];
    },
  });
  const cards = createMatchData({
    ...policy.sources,
    activities: { projects, pool: async () => ({ ids: [] }) },
    profiles: { ...policy.sources.profiles, matchPage: async () => ({ page: null }) },
  });
  Object.assign(data, { members: cards.members, card: cards.card, ownCard: cards.ownCard });
  const find = () => match.find(owner, { query });
  const browse = (text = query) => match.browse(owner, { text, limit: 4, offset: 0 });
  const rows = () => policy.journal.session(s.actor, s.eventId, owner.conversationId);
  return { ...gate, find, browse, rows, projects, items, entry };
}

it("团队交件仅剩一人在场时，推荐给模型的本场记录仍标明团队作品", async () => {
  const { data, s, entry } = exhibition();
  const card = await data.card(s.eventId, s.actor, s.target);
  const project = card?.facts.find((row) => row.block === "本场项目");
  expect(project?.text).toContain("团队作品");
  expect(project?.text).not.toMatch(/一个人做|独立完成/);
  expect(project?.text).not.toContain(entry.team_name);
});

it("唯一相关证据是本场项目时，路演对话能选到作者，理由说明成果归属", async () => {
  const { s, find, match, owner, visible, projects, entry, chat, rows } = exhibition();
  const result = await find();
  expect(result.people).toHaveLength(1);
  const [author] = result.people;
  expect(author?.id).toBe(s.target);
  expect(author?.reason).toContain(entry.title);
  expect(author?.reason).toContain("团队作品");
  expect(author?.reason).not.toMatch(/对方写道|独立完成|一个人做/);
  expect(JSON.stringify(result)).not.toContain(entry.id);
  expect(await visible()).toBe(true);
  expect((await match.getPerson(owner, s.target)).brief.reason).toBe(author?.reason);
  expect(JSON.stringify(await rows())).not.toContain(entry.title);
  expect(JSON.stringify(chat.mock.calls)).toContain(entry.title);
  expect(projects.mock.calls.every(([input]) => input.event_id === s.eventId)).toBe(true);
});

it.each([
  ["青瓷：室内导览", "标注展区的无障碍路线"],
  ["青瓷", "为展馆设计室内导览并标注展区的无障碍路线"],
])("标题含标点或仅简介写明主题，卡片保留完整标题和署名 %s", async (title, summary) => {
  const { entry, browse } = exhibition();
  Object.assign(entry, { title, summary });
  const { people } = await browse();
  expect(people[0]?.reason).toContain("《" + title + "》（团队作品）");
});

it("取卡后交件已换版，不能把旧材料传进首次调用或领取曝光", async () => {
  const { data, find, chat, entry, claim } = exhibition();
  const read = data.members;
  data.members = async (...args) => {
    const cards = await read(...args);
    entry.summary = "更换了展区布置";
    return cards;
  };
  await expect(find()).rejects.toBeInstanceOf(MatchError);
  expect(chat).not.toHaveBeenCalled();
  expect(claim).not.toHaveBeenCalled();
});

it.each(["撤下", "换稿", "换署名", "换项目编号", "撤回引用"])(
  "项目支持的一次推荐在%s后不得再使用卡、对话或介绍来源",
  async (change) => {
    const { s, browse, match, owner, visible, service, entry, items, claim } = exhibition();
    const result = await browse();
    const id = result.people[0]?.recommendation_id;
    if (!id) throw new Error("没有交付项目卡");
    expect(claim).toHaveBeenCalledTimes(1);
    expect(claim.mock.calls[0]![0].surface).toBe("dialogue");
    expect(
      await service.source({
        user_id: s.actor,
        event_id: s.eventId,
        target_id: s.target,
        recommendation_id: id,
      }),
    ).toMatchObject({ available: true, proof: expect.any(Object) });
    const source = { userId: s.actor, eventId: s.eventId, recommendationId: id };
    expect((await match.getPerson(source, s.target)).brief.reason).toBe(result.people[0]?.reason);
    if (change === "撤下") items.pop();
    if (change === "换稿") entry.summary = "新稿改成介绍导览终端";
    if (change === "换署名") entry.members = [s.actor];
    if (change === "换项目编号") entry.id = randomUUID();
    if (change === "撤回引用") s.other.cite = [];
    expect(await visible()).toBe(false);
    expect(
      await service.source({
        user_id: s.actor,
        event_id: s.eventId,
        target_id: s.target,
        recommendation_id: id,
      }),
    ).toEqual({ available: false, proof: null });
    await expect(match.getPerson(source, s.target)).rejects.toBeInstanceOf(MatchError);
    await expect(match.getPerson(owner, s.target)).rejects.toBeInstanceOf(MatchError);
    await expect(match.cards(owner, [s.target])).rejects.toBeInstanceOf(MatchError);
  },
);

it("领取曝光时作品撤下，不能写推荐记录或把标题和简介交付给读者", async () => {
  const { browse, s, claim, items, rows, chat } = exhibition();
  claim.mockImplementationOnce(async () => {
    items.length = 0;
    return { ids: [s.target], unavailable: false };
  });
  await expect(browse()).rejects.toThrow("失效");
  expect(await rows()).toEqual([]);
  expect(chat).not.toHaveBeenCalled();
});

it("理解问题后作品撤下，在发送候选材料前停止，未交付不写推荐号", async () => {
  const { find, items, entry, replies, chat, rows } = exhibition();
  chat.mockImplementationOnce(async (request) => {
    items.pop();
    return replies.chat(request);
  });
  await expect(find()).rejects.toBeInstanceOf(MatchError);
  expect(chat).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(chat.mock.calls)).not.toContain(entry.title);
  expect(await rows()).toEqual([]);
});

it.each(["没有可引用的画像", "未获推荐授权", "已离场"])(
  "%s时本场项目不能补出推荐资格，也不领取曝光",
  async (caseName) => {
    const { s, browse, claim, rows } = exhibition();
    if (caseName === "没有可引用的画像") s.other.cite = [];
    if (caseName === "未获推荐授权") s.people = [s.me];
    if (caseName === "已离场") s.members.pop();
    expect((await browse()).people).toEqual([]);
    expect(claim).not.toHaveBeenCalled();
    expect(await rows()).toEqual([]);
  },
);

it("作品由别人署名时保留本人的普通资料，但不引用别人的项目", async () => {
  const { s, browse, claim, entry } = exhibition();
  entry.members = [s.actor];
  const result = await browse();
  expect(result.people[0]?.id).toBe(s.target);
  expect(result.people[0]?.reason).toContain("陶艺");
  expect(JSON.stringify(result.people)).not.toContain(entry.title);
  expect(claim.mock.calls[0]![0].candidates).toEqual([{ userId: s.target, tier: 0 }]);
});

it("仅有团队成果，不把简介里的授课、设备供给视为个人承诺", async () => {
  const { browse, claim, entry } = exhibition();
  entry.summary = "团队可提供设备出借，曾授课讲解室内导览";
  for (const request of ["想借室内导览设备", "找室内导览讲师"]) {
    const { people } = await browse(request);
    expect(people).toHaveLength(1);
    expect(people[0]?.reason).toContain("陶艺");
    expect(people[0]?.reason).not.toMatch(/授课|借|能帮|教学|讲师|设备/u);
  }
  expect(claim).toHaveBeenCalledTimes(2);
  expect(claim.mock.calls.every(([input]) => input.candidates[0]?.tier === 0)).toBe(true);
});

it("发现和队内找人不新增作品查询", async () => {
  const { discover, team, projects } = exhibition();
  await discover();
  await team();
  expect(projects).not.toHaveBeenCalled();
});
