import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { requestedChart } from "../src/chart-turn";
import { card, chart, workshop, first, other, question, claimed } from "./chart-harness";

it("每次新提问都提供新的调用指令，上一轮的回复和同一类型的旧图都不算交付", async () => {
  const room = workshop({});
  await room.submit("下个环节几点？", { answer: "下午三点。" });
  await room.submit("想找懂录音的人", { answer: "看看这两位。", before: card(room) });
  for (const [kind, text, answer] of [
    ["person", "请展示第一位的个人能力图", "个人能力图已经展示。"],
    ["pair", "把我跟木桥放到一张图里比较", "对照图已展示。"],
    ["event", question, claimed],
  ] as const) {
    const result = await room.submit(text, { answer, before: chart(room, kind) });
    const hint = result.messages.at(-2)!;
    expect(hint.role).toBe("system");
    expect(hint.content).toMatch(/本轮重新调用 ui_show_skills/);
    expect(hint.content).toContain(kind);
    if (kind !== "event") expect(hint.content).toContain("position=1");
    expect(room.grants.at(-1)?.expectedChart).toEqual(
      kind === "event" ? { kind } : { kind, person_id: first.id },
    );
    expect(result.answer).toContain("收音");
    expect(result.answer).not.toContain("展示");
    expect(result.recheck).toHaveBeenLastCalledWith([
      expect.objectContaining({
        type: "ui.directive",
        data: expect.objectContaining({ tool: "ui.show_skills" }),
      }),
    ]);
  }
  const failed = await room.submit("再来一张全员能力图", { answer: claimed });
  expect(failed.messages.some((entry) => entry.content === claimed)).toBe(false);
  expect(failed.answer).toContain("再说一次");
  expect(failed.deltas).toHaveLength(1);
  expect(failed.answer).not.toContain("放进对话");
  expect(room.send).toHaveBeenCalledTimes(6);
});

it.each(["说得详细一点，展示全场的能力图", "大家都会什么？给我一张图表"])(
  "非图表事件、工具开始或结束均不能证明本轮出图，细说时不提前泄漏成功提示 %s",
  async (text) => {
    const room = workshop({});
    const call_id = randomUUID();
    const before = async () => {
      await room.append({
        type: "tool.started",
        data: { call_id, tool: "ui.show_skills", summary: "已开始" },
      });
      await room.append({
        type: "tool.finished",
        data: { call_id, tool: "ui.show_skills", ok: false, summary: "未完成" },
      });
    };
    const result = await room.submit(text, { answer: claimed, before });
    expect(result.answer).toContain("没放出来");
    expect(result.answer).not.toContain("查看原话");
    expect(result.deltas).toHaveLength(1);
    expect(room.send).toHaveBeenCalledTimes(1);
  },
);

it("全场图和全场技能人数提问在委派前锁定范围，不接受个人图或对照图", async () => {
  const room = workshop({});
  const text = "全场有多少人提到离线存储和用户访谈？给我看全场图";
  for (const question of [
    text,
    "给我看全场图",
    "全场有多少人提到离线存储和用户访谈？",
    "想看整场的图。",
  ])
    expect(requestedChart(question)).toBe("event");
  for (const other of [
    "全场有多少人报名？",
    "全场有多少人提交了作品？",
    "不要画全场图",
    "全场图标由谁设计？",
  ])
    expect(requestedChart(other)).toBeUndefined();
  for (const kind of ["person", "pair", "event"] as const) {
    const result = await room.submit(text, {
      answer: "全场有1人写了收音。",
      before: chart(room, kind),
    });
    expect(room.grants.at(-1)?.expectedChart).toEqual({ kind: "event" });
    if (kind === "event") {
      expect(result.answer).toContain("说不准");
      expect(result.answer).not.toContain("收音");
    } else expect(result.answer).toContain("再说一次");
  }
});

it("只核对本活动、本会话、本次请求的视图和人选", async () => {
  const room = workshop({});
  await room.submit("帮我找人", { answer: "看看这两位。", before: card(room) });
  for (const before of [
    chart(room, "person"),
    chart(room, "event", { event_id: randomUUID() }),
    chart(room, "event", { conversation_id: randomUUID() }),
  ]) {
    const result = await room.submit(question, { answer: claimed, before });
    expect(result.answer).toContain("再说一次");
  }
  const wrong = await room.submit("看第一位的能力图", {
    answer: "个人能力图已生成。",
    before: chart(room, "person", { person_id: other.id }),
  });
  expect(wrong.answer).toContain("再说一次");
});

it("上轮对照图不能充当本轮全场图，换图不多请求一次模型", async () => {
  const room = workshop({});
  await room.submit("找懂木工的朋友", { answer: "看看这两位。", before: card(room) });
  const pair = await room.submit("把我和第一位放在一张图里对照一下", {
    answer: "你和他的能力图已展示。",
    before: chart(room, "pair"),
  });
  expect(pair.answer).toMatch(/木工.*收音/u);
  const result = await room.submit("全场的人都会什么？给我看看图表", { answer: claimed });
  expect(result.messages.at(-2)?.content).toContain('{"kind":"event"}');
  expect(result.answer).toContain("再说一次");
  expect(room.send).toHaveBeenCalledTimes(3);
});

it("工具下发图表后权限收回，不能告诉用户图表可用", async () => {
  const room = workshop({});
  const result = await room.submit(question, {
    answer: claimed,
    before: chart(room, "event"),
    withdraw: true,
  });
  expect(result.answer).toContain("还看不了");
  expect(result.answer).not.toContain("放进对话");
});

it("按名字选人，用户解读原图时不要求重画", async () => {
  const room = workshop({});
  await room.submit("推荐两位会摄影的人", { answer: "看看这两位。", before: card(room) });
  const result = await room.submit("给木桥画一张技能图", {
    before: chart(room, "person"),
    answer: "已展示个人能力图。",
  });
  expect(result.messages.at(-2)?.content).toContain("kind=person，position=1");
  const answer = "实心格表示有亲手做过的记录。";
  const explanation = await room.submit("上一张图表如何解读？", { answer });
  expect(explanation.answer).toBe(answer);
  expect(explanation.messages.at(-2)?.role).toBe("assistant");
});

it("技能分布按明确人选出图，仅明确全场时才锁定全场类型", async () => {
  const room = workshop({});
  await room.submit("找做摄影的朋友", { answer: "看看这两位。", before: card(room) });
  const text = "给我看木桥的技能分布图";
  const answer = "木桥的能力分布图已展示。";
  const result = await room.submit(text, { before: chart(room, "person"), answer });
  expect(result.answer).toContain("收音");
  expect(result.messages.at(-2)?.content).toContain("kind=person，position=1");
  expect(room.grants.at(-1)?.expectedChart).toEqual({ kind: "person", person_id: first.id });
  const mismatch = await room.submit(text, { before: chart(room, "person"), answer: claimed });
  expect(mismatch.answer).toContain("再说一次");
  const event = await room.submit("看过木桥了，再看全场技能分布", {
    before: chart(room, "event"),
    answer: claimed,
  });
  expect(event.answer).toMatch(/1 人写了收音/u);
  expect(room.grants.at(-1)?.expectedChart).toEqual({ kind: "event" });
  expect(requestedChart("看一下技能分布")).toBe("unspecified");
});

it("没有开放权限就不能确认出图，真实的拒绝、澄清和对原图的提问照常保留", async () => {
  const room = workshop({});
  for (const policy of [{ purpose: "activity" as const }, { disabled: true }]) {
    const result = await room.submit(question, { answer: claimed, ...policy });
    expect(result.answer).toContain("画像发布");
    expect(result.messages.at(-2)?.content).toContain("没有人物图表权限");
    const answer = "本场暂未开放能力图表。";
    expect((await room.submit(question, { answer, ...policy })).answer).toBe(answer);
  }
  for (const answer of [
    "你想查看哪一位的能力图？",
    "我已展示两位候选，你想看哪一位的能力图？",
    "请问需要我为你生成哪位的图表？",
    "暂时无法为你生成图表，请稍后重试。",
  ]) {
    const result = await room.submit("给我看看个人能力图", { answer });
    expect(result.answer).toContain("哪一位");
    expect(result.messages).toHaveLength(0);
  }
  expect(requestedChart("上一张图里的实心格代表什么意思？")).toBeUndefined();
  expect(requestedChart("想认识会画图的人")).toBeUndefined();
  expect(requestedChart("看看他是否擅长数据分析")).toBeUndefined();
  expect(requestedChart("帮我找擅长做数据图表的人")).toBeUndefined();
  expect(requestedChart("不要画图，用文字回答")).toBeUndefined();
});

it.each([
  ["给我推荐擅长做数据图表的人", "你希望对方擅长哪方面？"],
  ["给我找做图表设计的同行", "你想找哪类人？"],
  ["请给我看看日程图表，路演几点？", "路演在下午两点开始。"],
])("找人、职业和日程里的图表不触发能力图核验，保留原问题和回答 %s", async (text, answer) => {
  const room = workshop({});
  const result = await room.submit(text, { answer });
  expect(result.answer).toBe(answer);
  expect(requestedChart(text)).toBeUndefined();
  expect(room.grants.at(-1)?.expectedChart).toBeUndefined();
  expect(result.messages.at(-2)?.content).not.toContain("本轮尚未出图");
});

it("越界序号或同名人选在工具委派前先问清楚，给出序号后可正常出图", async () => {
  const room = workshop({});
  const namesakes = [first, { ...other, name: first.name }];
  await room.submit("找两位朋友", { answer: "看看这两位。", before: card(room, namesakes) });
  for (const text of [
    "看第三位的能力图",
    "和第12位对比画张图",
    "看看第七位的技能分布图",
    "展示木桥的技能图",
    "给我看木桥的技能分布图",
  ]) {
    const result = await room.submit(text, {
      answer: "第一位的能力图已展示。",
      before: chart(room, "person"),
    });
    expect(result.answer).toContain("第几位");
    expect(result.messages).toHaveLength(0);
  }
  expect(room.send).toHaveBeenCalledTimes(1);
  expect(room.grants).toHaveLength(1);
  const result = await room.submit("看看第二位木桥的个人能力图", {
    answer: "已展示第二位的能力图。",
    before: chart(room, "person", { person_id: other.id }),
  });
  expect(result.answer).toContain("收音");
  expect(room.grants.at(-1)?.expectedChart).toEqual({ kind: "person", person_id: other.id });
});

it("出图声明后附带问题仍要核对指令与权限", async () => {
  const room = workshop({});
  const answer = "这是你要的全场能力图，点开可看原话，还需要继续吗？";
  expect((await room.submit(question, { answer })).answer).toContain("再说一次");
  const restricted = await room.submit(question, { answer, purpose: "activity" });
  expect(restricted.answer).toContain("还看不了");
});

it("单字同名和全角序号也按最近一批简卡确认", async () => {
  const room = workshop({});
  const namesakes = [first, other].map((person) => ({ ...person, name: "舟" }));
  await room.submit("找懂徒步的人", { answer: "看看这两位。", before: card(room, namesakes) });
  for (const text of ["看看舟的能力图", "给我看第３位的图"]) {
    const result = await room.submit(text, { answer: "已生成能力图。" });
    expect(result.answer).toContain("第几位");
  }
  expect(room.send).toHaveBeenCalledTimes(1);
});
