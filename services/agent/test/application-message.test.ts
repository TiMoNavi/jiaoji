import { expect, it } from "vitest";
import { validMessage } from "../src/drafts/message";

const mine = "我为校园开放日画了三条无障碍导览路线";
const theirs = "我做过路线标注";
const message =
  "你好，" + mine + "。看到你写的「" + theirs + "」，想请教一下，路线标注这块你是怎么处理的？";
const draft = { message, mine, theirs };

it.each([
  ["我画了12条路线", "我画了2条路线"],
  ["我画了2张地图和5张插画", "我画了5张地图和2张插画"],
  ["我没获得过设计奖", "我获得过设计奖"],
  ["我没画过路线图", "我画过路线图"],
  ["我不做手环", "我在做手环"],
  ["我并非手环设计师", "我是手环设计师"],
  ["我画了十三条路线", "我画了三条路线"],
  ["我画了12条路线", "我画了12张路线"],
  ["我画了三条路线", "我画了三版路线"],
  ["我画了路线图", "我画了3条路线图"],
  ["我能做手环", "我做了手环"],
  ["我能做手环", "我在做手环"],
  ["我在做手环，画过地图", "我做过手环"],
  ["我协助设计手环", "我设计了手环"],
  ["我参与设计了手环", "我设计了手环"],
  ["我做过手环原型", "我做过手环"],
  ["我计划做手环", "我做了手环"],
  ["我想画路线图", "我在画路线图"],
  ["我画了地图", "我画了地图，做过路线标注"],
  ["我画了地图", "我画了地图。做过路线标注"],
  ["队友画了地图", "我画了地图"],
])("逐句核对数字、量词、主语和分工，不把 %s 改成 %s", (source, rewritten) => {
  const message = rewritten + "。看到你做过路线标注，想跟你聊聊路线标注。";
  expect(validMessage({ message, mine: source, theirs })).toBe(false);
});

it("即使双方都提到路线，也不能把对方的数量挪给自己", () => {
  const mine = "我画了12条路线";
  const theirs = "我画了2条路线";
  const message = "我画了2条路线，看到你画了2条路线，想聊聊画路线。";
  expect(validMessage({ mine, theirs, message })).toBe(false);
  expect(validMessage({ mine, theirs, message: message.replace("我画了2", "我画了12") })).toBe(
    true,
  );
});

it("能转述有明确依据的事情，不用逐句照抄，能从邀请自然收尾", () => {
  const mine = "我在录制剧场里的环境声";
  const theirs = "我给工作室修复过旧唱片";
  const message = "我在录制剧场环境声，看到你修复过旧唱片，想聊聊怎么修复。";
  expect(validMessage({ mine, theirs, message })).toBe(true);
});

it.each(["给社区画地图", "修过手环", "为校园开放日画了三条无障碍导览路线"])(
  "可补自然第一人称 %s",
  (line) => {
    expect(
      validMessage({ ...draft, mine: line, message: message.replace(mine, "我" + line) }),
    ).toBe(true);
  },
);

it("相同原话和提问重复主题仍能够辨明双方，不能给未完成的动作补成就", () => {
  const text = "路线标注";
  const value = "嗨，我在做路线标注。读到你提到的「路线标注」，想问问，路线标注你当时怎么做的？";
  expect(validMessage({ mine: text, theirs: text, message: value })).toBe(true);
  expect(validMessage({ ...draft, message: message.replace("这块", "获奖这块") })).toBe(false);
  expect(validMessage({ ...draft, message: message.replace("路线标注这块", "智能音箱这块") })).toBe(
    false,
  );
});

it.each([
  ["我曾经修复过旧唱片", "旧唱片", "旧唱片，你当时怎么处理的？"],
  ["我整理了录音档案", "录音档案", "录音档案，你当时怎么处理的？"],
  ["我学过配乐", "配乐", "关于配乐，你最初怎么入手的？"],
  ["我组织了排练", "排练", "排练这部分，你当时怎么安排的？"],
  ["我设计过音箱外壳", "外壳", "想请教一下，外壳这部分，你是怎么设计的？"],
  ["我选过麦克风", "麦克风", "麦克风这块，你当时是怎么取舍的？"],
  ["我测试了耳机", "耳机", "关于耳机，你当时怎么测试的？"],
])("自述补主语，按对方原话中的名词提问 %s", (theirs, topic, ending) => {
  const mine = "给剧场做声音装置";
  const message = "嗨，我" + mine + "。看到你分享的「" + theirs + "」，" + ending;
  expect(validMessage({ mine, theirs, message })).toBe(true);
  expect(
    validMessage({
      mine,
      theirs,
      message: message.replace(ending, ending.replace(topic, "灯光台")),
    }),
  ).toBe(false);
});

it.each(["我没做过路线标注", "我计划做路线标注", "如果有时间，我会做路线标注"])(
  "不得向否定、计划和条件句追问既有经验 %s",
  (line) => {
    const intro = "你好，" + mine + "。看到你写的「" + line + "」，";
    expect(
      validMessage({ mine, theirs: line, message: intro + "想请教一下，你当时怎么做的？" }),
    ).toBe(false);
    expect(validMessage({ mine, theirs: line, message: intro + "想跟你聊聊路线标注。" })).toBe(
      true,
    );
  },
);
