import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { MatchFindOutput, UiDirective } from "@jiaoji/schema";
import { createTestDb } from "@jiaoji/db/testing";
import { confirmDialogue, openDialogue } from "../src/dialogue/access";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { MatchError } from "../src/service";
import { guarded, query } from "./fixtures/authorized-dialogue";
import { createMatchTools } from "../src/tools";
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

it.each(["未发布", "活动已结束", "被移出"])(
  "%s 时自述、浏览和旧工具直调都不能解锁或问模型",
  async (scenario) => {
    const { s, match, owner, chat, find, browse, visible } = guarded(db);
    if (scenario === "未发布") s.published = false;
    if (scenario === "活动已结束") s.ended = true;
    if (scenario === "被移出") s.members.shift();
    for (const call of [
      find,
      browse,
      () => match.askAbout(owner, [s.target], "请介绍"),
      () => match.shortlist(owner),
      () => match.introduce(owner, { id: s.target }),
      () => match.need(owner),
    ])
      await expect(call()).rejects.toBeInstanceOf(MatchError);
    expect(await visible([], false)).toBe(false);
    expect(chat).not.toHaveBeenCalled();
  },
);

it("核验空答复也必须能找回同一场、同一次入场、同一发布版的会话", async () => {
  const { s, chat, find, visible } = guarded(db);
  expect(await visible([], false)).toBe(true);
  expect(await visible([], true)).toBe(false);
  chat.mockResolvedValueOnce({
    content: JSON.stringify({ status: "clarify", question: "请说说你遇到的问题？" }),
  });
  await find();
  expect(await visible([], true)).toBe(true);
  expect(await visible([randomUUID()])).toBe(false);
  s.members[0]!.admission_id = randomUUID();
  expect(await visible([], true)).toBe(false);
});

it("从服务端绑定的活动找人，按本人核算模型用量并用刚核准的依据写理由", async () => {
  const { s, find, owner, match, visible, chat, journal, defaults } = guarded(db);
  const result = await find();
  expect(result.people).toHaveLength(1);
  const brief = result.people[0]!;
  expect(brief.id).toBe(s.target);
  expect(brief.reason).toMatch(/室内定位.*路线图/);
  expect(brief.evidence).toBe(s.other.cite[0]!.text);
  expect(brief.evidence).not.toContain("路线图");
  expect(brief.recommendation_id).toBeTruthy();
  expect(defaults).not.toHaveBeenCalled();
  expect(await visible()).toBe(true);
  const usage = await journal.usage(s.actor, s.eventId);
  expect(usage).toMatchObject({
    calls: chat.mock.calls.length,
    totalTokens: chat.mock.calls.length * 17,
  });
  expect((await journal.usage(s.target, s.eventId)).calls).toBe(0);
  const row = await journal.read(s.actor, s.eventId, brief.recommendation_id!);
  expect(row).toMatchObject({ surface: "dialogue", sessionId: owner.conversationId });
  expect((await match.getPerson(owner, s.target)).brief.recommendation_id).toBe(
    brief.recommendation_id,
  );
});

it("实际找人工具与展示简卡保留同一份本人原话，只在界面一侧带头像和主页入口", async () => {
  const { s, match, owner } = guarded(db);
  const tool = createMatchTools(match).find((entry) => entry.auditName === "match.find")!;
  const cards: UiDirective[] = [];
  const value = await tool.run(
    { ...owner, turn: 1 },
    { query },
    {
      async emitUi(directive) {
        const directive_id = randomUUID();
        cards.push(UiDirective.parse({ ...directive, directive_id }));
        return directive_id;
      },
    },
  );
  const result = MatchFindOutput.parse(value);
  const [card] = cards;
  if (card?.tool !== "ui.show_people") throw new Error("缺少简卡");
  expect(card.args.run_id).toBe(result.run_id);
  expect(result.people[0]?.evidence).toBe(s.other.cite[0]!.text);
  expect(result.people).toEqual(
    card.args.people.map(({ page: _page, handle: _handle, ...brief }) => brief),
  );
});

it("只浏览也复验排序依据；换方向的私密意向不进模型，浏览不会双扣曝光", async () => {
  const { s, browse, visible, chat, claim } = guarded(db);
  s.needs.set(s.target, needs("把误差记录画成路线图", true));
  const result = await browse();
  expect(result.people[0]?.reason).toContain("室内定位");
  expect(result.people[0]?.evidence).toBeUndefined();
  expect(JSON.stringify(result.people)).not.toMatch(/误差记录|路线图|互补/);
  expect(chat).not.toHaveBeenCalled();
  expect(claim).toHaveBeenCalledTimes(1);
  expect(claim.mock.calls[0]![0]).toMatchObject({ surface: "dialogue", limit: 4 });
  expect(await visible()).toBe(true);
  s.needs.get(s.target)!.rank[0]!.version++;
  expect(await visible()).toBe(false);
});

it.each(["下架", "重新入场", "撤回后授权", "换阶段", "新发布版", "读者退出"])(
  "%s 会封住整段旧会话，不能续问或单独取卡",
  async (reason) => {
    const { s, browse, match, owner, chat, visible } = guarded(db);
    await browse();
    if (reason === "下架") s.people = [s.me];
    if (reason === "重新入场") s.members[1]!.admission_id = randomUUID();
    if (reason === "撤回后授权") Object.assign(s.other, { consent_revision: "a".repeat(64) });
    if (reason === "换阶段") s.event.phase_version = 12;
    if (reason === "新发布版") s.me.pub_no++;
    if (reason === "读者退出") s.members.shift();
    expect(await visible()).toBe(false);
    await expect(match.getPerson(owner, s.target)).rejects.toBeInstanceOf(MatchError);
    await expect(match.askAbout(owner, [s.target], "说说细节")).rejects.toBeInstanceOf(MatchError);
    await expect(match.cards(owner, [s.target])).rejects.toBeInstanceOf(MatchError);
    expect(chat).not.toHaveBeenCalled();
  },
);

it("直接填别人的编号不能通过对话查人或起草介绍", async () => {
  const { s, match, owner, chat } = guarded(db);
  await expect(match.getPerson(owner, s.target)).rejects.toBeInstanceOf(MatchError);
  await expect(match.introduce(owner, { id: s.target })).rejects.toBeInstanceOf(MatchError);
  expect(chat).not.toHaveBeenCalled();
});

it("对话找人等待模型时发生撤回，不再送下一份材料也不下发旧卡", async () => {
  const { s, chat, find, replies } = guarded(db);
  chat.mockImplementationOnce(async (request) => {
    s.published = false;
    return replies.chat(request);
  });
  await expect(find()).rejects.toBeInstanceOf(MatchError);
  expect(chat).toHaveBeenCalledTimes(1);
});

it("从卡片进详情校验推荐号，查询格式无效不能回落到最近活动", async () => {
  const { s, app, discover, defaults } = guarded(db);
  const item = (await discover()).items.find((row) => row.kind === "person");
  if (item?.kind !== "person") throw new Error("缺少卡片");
  const base = "/api/match/people/" + s.target;
  const path = base + "?event_id=" + s.eventId + "&recommendation_id=";
  expect((await app.request(path + item.person.recommendation_id)).status).toBe(200);
  expect((await app.request(path + randomUUID())).status).toBe(404);
  expect((await app.request(base + "?conversation=x")).status).toBe(400);
  expect((await app.request(base + "?event_id=x")).status).toBe(400);
  expect(
    (await app.request(base + "?event_id=" + s.eventId + "&event_id=" + s.eventId)).status,
  ).toBe(400);
  s.other.pub_no++;
  expect((await app.request(path + item.person.recommendation_id)).status).toBe(404);
  expect(defaults).not.toHaveBeenCalled();
});

it("即使主理由没变，同发布版收紧另一条引用权限时旧对话也不能复用", async () => {
  const { s, browse, visible } = guarded(db);
  const more = fact("为电子绘本配音");
  s.other.cite.push(more);
  s.other.rank.push(more);
  await browse();
  expect(await visible()).toBe(true);
  s.other.cite = s.other.cite.filter((item) => item.id !== more.id);
  expect(await visible()).toBe(false);
});

it("没画像也能回答本场基本事实，不向模型提供成员名单", async () => {
  const { s, match, chat, owner } = guarded(db);
  s.published = false;
  const info = await match.eventInfo(owner);
  expect(info.title).toBe(s.event.title);
  expect(JSON.stringify(info)).not.toContain(s.target);
  expect(chat).not.toHaveBeenCalled();
  s.members.shift();
  await expect(match.eventInfo(owner)).rejects.toBeInstanceOf(MatchError);
});

it.each(["会话", "日志", "需要", "项目"])(
  "复查旧会话%s时关闭找人，不得再交付历史记录",
  async (change) => {
    const { s, visible, browse, sessions, journal, evidence, policy } = guarded(db);
    await browse();
    expect(await visible()).toBe(true);
    function close() {
      s.entrances = { people: false };
    }
    if (change === "会话") {
      const get = sessions.get.bind(sessions);
      vi.spyOn(sessions, "get").mockImplementationOnce(async (key) => {
        const state = await get(key);
        close();
        return state;
      });
    }
    if (change === "日志") {
      const session = journal.session.bind(journal);
      vi.spyOn(journal, "session").mockImplementationOnce(async (...args) => {
        const rows = await session(...args);
        close();
        return rows;
      });
    }
    if (change === "需要")
      evidence.mockImplementationOnce(async () => {
        close();
        return s.needs;
      });
    if (change === "项目")
      policy.sources.activities.projects = async () => {
        close();
        return { items: [] };
      };
    expect(await visible()).toBe(false);
    expect(s.entrances?.people).toBe(false);
  },
);

it("模型取证结束前关闭找人，工具不再获得这份授权", async () => {
  const { s, browse, sessions, policy, owner, defaults } = guarded(db);
  await browse();
  const scope = await openDialogue(
    policy,
    { sessions, resolveEvent: defaults },
    owner,
    [s.target],
    true,
  );
  policy.sources.activities.projects = async () => {
    s.entrances = { people: false };
    return { items: [] };
  };
  await expect(confirmDialogue(scope)).rejects.toMatchObject({ code: "forbidden" });
});

it("保存工具会话期间关闭找人，不回传卡片或名单，旧记录也不再可见", async () => {
  const { s, sessions, match, owner, visible } = guarded(db);
  const save = sessions.set.bind(sessions);
  vi.spyOn(sessions, "set").mockImplementationOnce(async (key, state) => {
    await save(key, state);
    s.entrances = { people: false };
  });
  const emitUi = vi.fn(async () => randomUUID());
  const tool = createMatchTools(match).find((t) => t.auditName === "match.find")!;
  const result = await tool.run({ ...owner, turn: 1 }, { query }, { emitUi });
  expect(result).toEqual({ error: expect.stringContaining("找人") });
  expect(emitUi).not.toHaveBeenCalled();
  expect(await visible()).toBe(false);
});

it.each([0, 1])("读取旧会话证据时第 %i 位成员重新入场，不交付历史记录", async (index) => {
  const { s, browse, visible, evidence } = guarded(db);
  await browse();
  evidence.mockImplementationOnce(async () => {
    s.members[index]!.admission_id = randomUUID();
    return s.needs;
  });
  expect(await visible()).toBe(false);
});

it.each([0, 1])("保存找人会话期间第 %i 位成员重新入场，不交付旧卡", async (index) => {
  const { s, sessions, browse, visible } = guarded(db);
  const save = sessions.set.bind(sessions);
  vi.spyOn(sessions, "set").mockImplementationOnce(async (key, state) => {
    await save(key, state);
    s.members[index]!.admission_id = randomUUID();
  });
  await expect(browse()).rejects.toBeInstanceOf(MatchError);
  expect(await visible()).toBe(false);
});
