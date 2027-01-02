import { expect, it } from "vitest";
import { answerFromCards, createPresenter } from "../src/models";
import { present } from "../src/present";
import { matchContext, phaseFocus, matchContextKey } from "../src/types";
import {
  author,
  eventId,
  frame,
  happening,
  query,
  recordedChat,
  scenes,
  search,
  support,
  team,
  viewerId,
} from "./fixtures/match-context";

it("六类活动各五段，使用服务端实际时段，时间空隙内不猜测目标", () => {
  expect(scenes).toHaveLength(30);
  expect(new Set(scenes.map((scene) => scene.template)).size).toBe(6);
  const event = happening(scenes[2]!);
  expect(matchContext(event)).toEqual(frame(scenes[2]));
  expect(matchContext({ ...event, phase_gap: true }).phase).toBeUndefined();
  expect(matchContext({ ...event, current_phase: "unknown" }).phase).toBeUndefined();
});

it.each(scenes)("$template · $label 的每个模型步骤只带当前活动与时段", async (scene) => {
  const { sent, chat } = recordedChat();
  const card = support();
  const context = matchContext(happening(scene));
  expect(context).toEqual(frame(scene));
  const outcome = await search(context, [card], chat);
  const input = { query, intent: outcome.intent, card, pick: outcome.picks[0]!, context };
  const result = await present(createPresenter(chat), input);
  expect(result.source).toBe("model");
  await answerFromCards(chat, {
    question: "做过什么？",
    people: [{ label: "林木", card }],
    context,
  });
  expect(sent.map((request) => request.label)).toEqual([
    "意图理解",
    "需求推理",
    "批量评估",
    "推荐文案",
    "文案核对",
    "追问回答",
  ]);
  for (const request of sent) {
    const text = request.user;
    for (const field of [
      scene.template,
      context.title,
      context.description,
      context.audience,
      scene.label,
      scene.goal,
    ])
      expect(text, request.label).toContain(field);
    expect(text).not.toMatch(/UNUSED-CODE|不发给模型|内部分类|其他阶段的目标|林木/u);
    for (const identifier of [eventId, viewerId, card.userId])
      expect(text).not.toContain(identifier);
    if (scene.template !== "hackathon") expect(text).not.toMatch(/参赛者|黑客松/u);
  }
});

it("同一个问题，同样的核验强度，组队看队友、开发看解难、路演看作者", async () => {
  const partner = team();
  const solver = support();
  const creator = author();
  for (const [index, preferred] of [
    [1, partner],
    [2, solver],
    [3, creator],
  ] as const) {
    const { chat, sent } = recordedChat();
    const context = frame(scenes[index]);
    const { picks } = await search(context, [solver, creator, partner], chat);
    expect(picks[0]!.userId).toBe(preferred.userId);
    expect(picks[0]!.score).toBeGreaterThan(picks[1]!.score);
    expect(picks[0]!.verified.fits[0]!.quote).toBe(preferred.facts[0]!.text);
    const direction = ["", "队友", "解难", "作品作者"][index]!;
    expect(sent.every((request) => request.user.includes(direction))).toBe(true);
  }
});

it("阶段变化后，旧选择不能再送去改写理由，同一阶段改目标也失效", async () => {
  const { chat, sent } = recordedChat();
  const card = support();
  const context = frame();
  const { intent, picks } = await search(context, [card], chat);
  const draft = { query, intent, pick: picks[0]!, card };
  const presenter = createPresenter(chat);
  for (const changed of [frame(scenes[3]), { ...context, phaseVersion: 99 }]) {
    await expect(present(presenter, { ...draft, context: changed })).rejects.toThrow(/时段|活动/u);
  }
  expect(sent.map((request) => request.label)).toEqual(["意图理解", "需求推理", "批量评估"]);
});

it("没有新时段字段的旧活动照常找人，文案不硬塞比赛身份", async () => {
  const { chat, sent } = recordedChat();
  const { picks } = await search(undefined, [support()], chat);
  expect(picks).toHaveLength(1);
  expect(JSON.stringify(sent)).not.toMatch(/参赛者|黑客松/u);
});

it("多个请求共用模型实例也不串场", async () => {
  const { chat, sent } = recordedChat();
  const a = { ...frame(), title: "甲场导览" };
  const b = { ...frame(scenes[7]), title: "乙场地图" };
  await Promise.all([search(a, [team()], chat), search(b, [author()], chat)]);
  for (const request of sent) {
    expect(Number(request.user.includes(a.title)) + Number(request.user.includes(b.title))).toBe(1);
  }
});

it("评分只看被核验的引用，同张卡里没有被引用的招募信息不加分", async () => {
  const { chat } = recordedChat();
  const unrelated = support();
  const same = support();
  const uncited = team().facts[0]!;
  unrelated.facts.push(uncited);
  const { picks } = await search(frame(), [unrelated, same], chat);
  expect(picks).toHaveLength(2);
  expect(picks[0]!.score).toBe(picks[1]!.score);
  expect(picks.flatMap((item) => item.verified.fits.flatMap((fit) => fit.facts))).not.toContain(
    uncited.id,
  );
});

it("按本场配置和步骤布局取证，自定编号可用，改目标直接反映在推荐上下文", () => {
  const event = happening(scenes[1]!);
  const phase = event.profile.phases[1]!;
  phase.id = "day-2";
  phase.goal = "寻找愿意一起设计夜间导览的人";
  phase.layout = "showcase";
  phase.period = "live";
  event.current_phase = phase.id;
  const context = matchContext(event);
  expect(context.phase?.goal).toBe(phase.goal);
  expect(phaseFocus(context)).toBe("showcase");
  phase.layout = "workshop";
  expect(phaseFocus(matchContext(event))).toBe("workshop");
  expect(matchContextKey(matchContext(event))).not.toBe(matchContextKey(context));
  phase.period = "after";
  expect(phaseFocus(matchContext(event))).toBeUndefined();
  expect(phaseFocus({ ...context, phaseGap: true })).toBeUndefined();
  expect(phaseFocus({ ...context, template: "forum" })).toBeUndefined();
});
