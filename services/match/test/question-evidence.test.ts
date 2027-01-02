import { expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { createMatchService, MemorySessions } from "../src/service";
import type { ChatFn, ChatRequest } from "../src/models";
import { dialogue, owner } from "./fixtures/dialogue-service";
import { author, cardOf, eventId } from "./fixtures/match-context";
import { answerQuestion } from "../src/service/questions";

function twoPeople() {
  const d = dialogue();
  const other = author();
  d.state.cards.push(other);
  d.state.profiles.set(other.userId, { id: other.userId, name: "纸鸢", tagline: "室内导览" });
  return { ...d, ids: d.state.cards.map((card) => card.userId) };
}

const onlyFacts = "请只根据资料说说第一位具体做过什么？";

it("写回答和核对时名单顺序与事实分组保持一致，不能把第二位的作品放到第一位名下", async () => {
  const { service, ids, sent, state } = twoPeople();
  await service.askAbout(owner, ids, "请比较段小槐和纸鸢做过什么？");
  expect(sent.map((r) => r.label)).toEqual(["追问回答", "文案核对"]);
  for (const req of sent) {
    const blocks = [...req.user.matchAll(/<ta name="第(\d+)位">([\s\S]*?)<\/ta>/gu)];
    expect(blocks.map((row) => row[1])).toEqual(["1", "2"]);
    for (const [i, block] of blocks.entries()) {
      expect(block[2]).toContain(state.cards[i]!.facts[0]!.text);
      expect(block[2]).not.toContain(state.cards[1 - i]!.facts[0]!.text);
    }
    expect(req.user).not.toMatch(/段小槐|纸鸢/u);
  }
  expect(sent[1]!.user).toMatch(/不能.*(?:串|挪|混)|错人/u);
});

it("其中一位失效就要求重选，不能悄悄把第二位改成第一位", async () => {
  const { service, sent, ids } = twoPeople();
  await expect(service.askAbout(owner, [randomUUID(), ids[1]!], onlyFacts)).rejects.toThrow(
    /权限|变化|重新/u,
  );
  expect(sent).toHaveLength(0);
});

function attempt(failures: number) {
  const { data, ids, state } = twoPeople();
  const reqs: ChatRequest[] = [];
  let count = 0;
  const invented = "在医学大会拿到奖项";
  const original = state.cards[0]!.facts[0]!.text;
  const chat: ChatFn = async (req) => {
    reqs.push(req);
    if (req.label === "追问回答") return { content: count < failures ? invented : original };
    if (req.label !== "文案核对") throw Error("多余调用");
    return { content: JSON.stringify({ unsupported: count++ < failures ? [invented] : [] }) };
  };
  const service = createMatchService({
    data,
    chat,
    sessions: new MemorySessions(),
    resolveEvent: async () => eventId,
    eventContext: async () => state.event,
  });
  return { ask: () => service.askAbout(owner, [ids[0]!], onlyFacts), reqs, invented, original };
}
it("仅核对经历时不强制补开场或邀请，核对拒绝后只用更正并重新核实的回答", async () => {
  const { ask, reqs, invented, original } = attempt(1);
  expect(await ask()).toEqual({ answer: original, grounded: true });
  expect(reqs).toHaveLength(4);
  expect(reqs[0]!.user).toContain("问事实就答事实");
  expect(reqs[0]!.user).not.toContain("结尾给一句行动建议");
  expect(reqs[2]!.user).toContain(invented);
});
it("两次都没有依据只返回允许引用的原句", async () => {
  const { ask, reqs, invented, original } = attempt(2);
  const result = await ask();
  expect(result.grounded).toBe(false);
  expect(reqs).toHaveLength(4);
  expect(result.answer).toContain(original);
  expect(result.answer).not.toContain(invented);
});

it("回答和核对都不把做过纸桥测试升级成负责测试", async () => {
  const { service, state, sent } = dialogue();
  state.viewer!.facts = cardOf("我做过纸桥承重测试").facts;
  const card = state.cards[0]!;
  card.facts = cardOf("我参与了纸桥承重测试").facts;
  await service.askAbout(owner, [card.userId], "适合跟我组队吗");
  expect(sent.map(({ label }) => label)).toEqual(["追问回答", "文案核对"]);
  for (const { user } of sent) {
    expect(user).toContain("我做过纸桥承重测试");
    expect(user).toContain("我参与了纸桥承重测试");
    expect(user).toMatch(/“参与”或“做过”.*不能改成“负责”或“主导”.*退回/u);
  }
});

it.each([
  ["适合跟我组队吗", "分工只作建议"],
  ["能帮我什么", "哪一步可以请教"],
  ["第一句说什么", "能直接发给对方的开场白"],
])("回答和核对都针对问法，分别给双方原文和事实类别 · %s", async (question, instruction) => {
  const { service, state, sent } = dialogue();
  const card = state.cards[0]!;
  state.viewer!.facts = cardOf("负责手绘场馆路线图").facts;
  card.facts = cardOf("愿意参与导览校对", "offer", "offers").facts;
  await service.askAbout(owner, [card.userId], question);
  expect(sent).toHaveLength(2);
  for (const { user } of sent) {
    expect(user).toContain(instruction);
    expect(user).toContain("双方各取一处相关细节");
    expect(user).toContain("正文中绝不写序号");
    expect(user).toContain("不类推能力或用途");
    expect(user).toContain("不得把活动主题当成两人的项目或分工");
    expect(user).toMatch(/<you>\s*<fact role="evidence">负责手绘场馆路线图/u);
    expect(user).toMatch(/<ta name="第1位">\s*<fact role="offer">愿意参与导览校对/u);
  }
  expect(sent[1]!.user).toContain("只复述一方也需重写");
  expect(sent[1]!.user).toContain("没有直接交集的开场白允许只问对方一件事");
  if (question !== "第一句说什么") {
    for (const { user } of sent) expect(user).toContain("务必明确说资料没写哪方面的经验");
  }
});

it("缺少提问人的事实时明确说明限制，开场白不虚构自己的情况", async () => {
  const { service, state, sent } = dialogue();
  state.viewer!.facts = [];
  await service.askAbout(owner, [state.cards[0]!.userId], "第一句说什么");
  for (const { user } of sent) {
    expect(user).toContain("没有提问人可引用的资料");
    expect(user).toContain("不编提问人的情况");
    expect(user).not.toContain("双方各取一处相关细节");
  }
});

it("非授权事实、含社交账号的原文和模型返回的联系方式都不进入核对或兜底", async () => {
  const sent: ChatRequest[] = [];
  const card = cardOf("修复了拐角会跳楼层的问题");
  card.facts.push(
    { ...card.facts[0]!, id: "rank", text: "只作排序" },
    { ...card.facts[0]!, id: "social", text: "查阅笔记 小红书：纸飞机" },
  );
  const chat: ChatFn = async (request) => {
    sent.push(request);
    return { content: "联系我 person@example.invalid" };
  };
  const result = await answerQuestion(chat, {
    question: "能帮我什么",
    people: [{ label: "测试称呼", card }],
    isCitable: (record) => record.id !== "rank",
  });
  expect(sent.map(({ label }) => label)).toEqual(["追问回答", "追问回答"]);
  expect(result.grounded).toBe(false);
  expect(result.answer).toContain("修复了拐角会跳楼层的问题");
  expect(JSON.stringify({ result, sent })).not.toMatch(/只作排序|小红书|测试称呼|example/u);
});

it.each(["第1位", "第 1 位", "第１位", "第一位", "可以交流。第 １ 位"])(
  "单人答复不能照抄内部序号 %s，重复出现则只展示无序号的获准原话",
  async (alias) => {
    const people = [{ label: "千海", card: cardOf("参加过划艇比赛") }];
    const calls: string[] = [];
    const chat: ChatFn = async ({ label }) => {
      calls.push(label);
      return { content: label === "追问回答" ? alias + "参加过划艇比赛。" : '{"unsupported":[]}' };
    };
    const result = await answerQuestion(chat, { question: "能帮我什么", people });
    expect(calls).toEqual(["追问回答", "追问回答"]);
    expect(result.grounded).toBe(false);
    expect(result.answer).not.toMatch(/第\s*[1１一]\s*位/u);
    expect(result.answer).toContain("参加过划艇比赛");
  },
);

it.each(["TA 在比赛中拿到第1位。", "TA 把安全放在第一位。"])(
  "正文排名不作匿名编号拦截 · %s",
  async (answer) => {
    const people = [{ label: "池溪", card: cardOf(answer) }];
    const chat: ChatFn = async ({ label }) => ({
      content: label === "追问回答" ? answer : '{"unsupported":[]}',
    });
    const result = await answerQuestion(chat, { question: "做过什么", people });
    expect(result).toEqual({ grounded: true, answer });
  },
);

it.each([true, false])("多人核对通过或回退原句都按原始序号标明归属 · %s", async (grounded) => {
  const people = [
    { label: "池溪", card: cardOf("参加过划艇比赛") },
    { label: "千海", card: cardOf("参加过飞盘比赛") },
  ];
  const answer = "第1位参加过划艇比赛，第2位参加过飞盘比赛。";
  const chat: ChatFn = async ({ label }) => ({
    content:
      label === "追问回答" ? answer : JSON.stringify({ unsupported: grounded ? [] : [answer] }),
  });
  const result = await answerQuestion(chat, { question: "他们做过什么", people });
  expect(result.grounded).toBe(grounded);
  expect(result.answer).toMatch(/第1位.*划艇比赛.*第2位.*飞盘比赛/su);
});

it("核对拒绝跨领域联想后，重写只留下直接交集并明说另一问题缺少依据", async () => {
  const invented = "记录音轨可能对排查供电故障有参考";
  const grounded = "你们都做过录音，可以聊音轨标记。TA没写供电排查经验。";
  const sent: ChatRequest[] = [];
  const responses = [
    invented,
    JSON.stringify({ unsupported: [invented] }),
    grounded,
    '{"unsupported":[]}',
  ];
  const chat: ChatFn = async (request) => {
    sent.push(request);
    return { content: responses.shift()! };
  };
  const input = {
    question: "能帮我什么",
    asker: cardOf("录过访谈，最近遇到供电故障"),
    people: [{ label: "明塘", card: cardOf("实地录音并为音轨做过标记") }],
  };
  expect(await answerQuestion(chat, input)).toEqual({ answer: grounded, grounded: true });
  expect(sent[1]!.user).toContain("哪怕用了“可能”");
  expect(sent[2]!.user).toContain(invented);
  expect(sent[3]!.user).toContain("证据缺口");
});

it.each([
  ["能展开讲讲他的经历吗？", 320],
  ["详细介绍一下", 320],
  ["请细说", 320],
  ["他具体做了什么？", 160],
  ["片子什么时候展开活动？", 160],
  ["不要详细介绍，一句话就好", 160],
  ["不用展开说", 160],
] as const)("回答与核对都遵守同一长度 · %s", async (question, limit) => {
  const people = [{ label: "之禾", card: cardOf("演示过声音采集") }];
  const body = "桥".repeat(limit - 1) + "🌱";
  const sent: ChatRequest[] = [];
  const chat: ChatFn = async (request) => {
    sent.push(request);
    return { content: request.label === "追问回答" ? body : '{"unsupported":[]}' };
  };
  expect(await answerQuestion(chat, { question, people })).toEqual({
    answer: body,
    grounded: true,
  });
  expect(sent).toHaveLength(2);
  for (const call of sent) expect(call.user).toContain(`不超过 ${limit} 字`);
});

it("超长回答先重写再核对，不能截断限定条件后直接交付", async () => {
  const people = [{ label: "之禾", card: cardOf("做过户外录音") }];
  const text = "做过户外录音，周六没空。";
  const responses = ["可以帮忙".repeat(45) + "但还需要确认", text, '{"unsupported":[]}'];
  const requests: ChatRequest[] = [];
  const chat: ChatFn = async (request) => {
    requests.push(request);
    return { content: responses.shift()! };
  };
  expect(await answerQuestion(chat, { people, question: "能帮我吗？" })).toEqual({
    answer: text,
    grounded: true,
  });
  expect(requests.map((request) => request.label)).toEqual(["追问回答", "追问回答", "文案核对"]);
  expect(requests[1]?.user).toContain("保留必要事实和限制条件");
});

it.each([
  ["想问问他的经历", 160],
  ["请展开讲讲", 320],
] as const)("两次超长后只回退到能放下的完整原话 · %s", async (question, limit) => {
  const card = cardOf("我可以借出器材".repeat(60) + "，但要先获批准");
  const other = cardOf("调试过室内定位系统");
  const people = [
    { label: "之禾", card },
    { label: "南林", card: other },
  ];
  const chat: ChatFn = async () => ({ content: "不应出现".repeat(100) });
  const result = await answerQuestion(chat, { people, question });
  expect(result.grounded).toBe(false);
  expect(limit).toBeLessThanOrEqual(320);
  expect(Array.from(result.answer).length).toBeLessThanOrEqual(320);
  expect(result.answer).toContain("第2位：调试过室内定位系统");
  expect(result.answer).not.toMatch(/器材|不应出现|第1位/u);
});

it("没通过核对时每人给出多条原话，不让人误以为其他事没写", async () => {
  const [first, ...rest] = ["做过离线存储", "组织过两次用户访谈", "对产品设计感兴趣"];
  const card = cardOf(first!);
  card.facts.push(...rest.map((text, index) => ({ ...card.facts[0]!, id: "more" + index, text })));
  const people = [
    { label: "之禾", card },
    { label: "南林", card: cardOf("聊过二十多位同学") },
  ];
  const chat: ChatFn = async () => ({ content: "" });
  const { answer, grounded } = await answerQuestion(chat, { people, question: "谁更会做访谈？" });
  expect(grounded).toBe(false);
  for (const text of [first!, ...rest, "聊过二十多位同学"]) expect(answer).toContain(text);
});
