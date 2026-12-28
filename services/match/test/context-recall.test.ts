import { expect, it } from "vitest";
import { InMemoryExposure } from "../src/exposure";
import { answerFromCards, createMatchModels } from "../src/models";
import { find } from "../src/pipeline";
import { RecallIndex, hybridRecall } from "../src/recall";
import type { Intent, MatchCard } from "../src/types";
import { cardOf, frame, recordedChat, scenes, viewerId } from "./fixtures/match-context";

async function recall(cards: MatchCard[], goal: string, index = new RecallIndex(cards)) {
  const intent: Intent = { goal, helpKind: "", constraints: [], exclude: [], layer: "now" };
  const result = await hybridRecall(cards, index).candidates(intent, [], {
    askerId: viewerId,
    exclude: new Set([viewerId]),
    context: frame(scenes[11]),
  });
  return result.map((row) => row.card.userId);
}

it("授权的兴趣可以找到同好，不把玩伴推成教练", async () => {
  const weekend = cardOf("每周六都在公园玩飞盘", "interest", "interests");
  const teacher = cardOf("我能教新手练习飞盘", "offer", "offers");
  const cards = [weekend, teacher];
  expect(await recall(cards, "找飞盘玩伴")).toContain(weekend.userId);
  expect(await recall(cards, "找飞盘教练")).toEqual([teacher.userId, weekend.userId]);
  expect(await recall(cards, "想找人教我飞盘")).toEqual([teacher.userId, weekend.userId]);
});

it("单片机和 MCU 同义，电影缩写不扩大，缺概念词表仍按正文召回", async () => {
  const board = cardOf("负责 MCU 固件和调试");
  const film = cardOf("剪过漫威 MCU 电影解说视频");
  const unrelated = cardOf("参与日语字幕校正");
  const cards = [board, film, unrelated];
  for (const [goal, id] of [
    ["想找做过单片机的人", board.userId],
    ["电影 MCU", film.userId],
    ["日语字幕", unrelated.userId],
  ] as const) {
    const order = await recall(cards, goal);
    expect(order[0]).toBe(id);
    expect(new Set(order)).toEqual(new Set(cards.map((card) => card.userId)));
  }
});

it("旧概念词表只参与找人，不会把额外的标签附加为候选事实", async () => {
  const person = cardOf("用 TinyML 做过网络剪枝");
  const index = new RecallIndex([person], new Map([[person.userId, ["模型压缩"]]]));
  const have = await recall([person], "模型压缩", index);
  expect(have).toEqual([person.userId]);
  expect(JSON.stringify(person.facts)).not.toContain("模型压缩");
});

it("电影问题的候选角度只写了 MCU，电影排在单片机前", async () => {
  const clips = cardOf("参与拍摄了漫威电影的评论短片");
  const board = cardOf("单片机外设驱动调试");
  const cards = [clips, board];
  const index = new RecallIndex(cards, new Map(cards.map((card) => [card.userId, ["MCU"]])));
  const intent: Intent = {
    goal: "剪过 MCU 电影短片",
    helpKind: "",
    constraints: [],
    exclude: [],
    layer: "now",
  };
  const angle = { id: "a1", label: "电影", description: "MCU", concepts: ["MCU"], criteria: [] };
  const result = await hybridRecall(cards, index).candidates(intent, [angle], {
    askerId: viewerId,
    exclude: new Set([viewerId]),
    context: frame(),
  });
  expect(result.map((row) => row.card.userId)).toEqual([clips.userId, board.userId]);
});

it("即使模型把明确找教练的需求写成找同好，也不拿兴趣当作能力评估", async () => {
  const hobby = cardOf("周末在附近公园玩飞盘", "interest", "interests");
  const { chat, sent } = recordedChat();
  const models = createMatchModels(chat);
  const result = await find({
    askerId: viewerId,
    context: frame(),
    query: "想找飞盘教练",
    models: {
      ...models,
      understand: async () => ({
        status: "ok",
        intent: {
          goal: "找飞盘同好",
          helpKind: "玩伴",
          constraints: [],
          exclude: [],
          layer: "now",
        },
      }),
    },
    recall: {
      async candidates() {
        return [{ card: hobby }];
      },
    },
    ledger: new InMemoryExposure(0),
    now: 1,
  });
  expect(result.status).toBe("empty");
  const batch = sent.find((request) => request.label === "批量评估");
  expect(batch?.user).toContain(hobby.facts[0]!.text);
  expect(batch?.user).toContain('role="interest"');
  expect(batch?.system).toContain("不能当作教学");
});

it("追问教学能力时不可把爱好放入教学依据，正常问爱好仍可使用", async () => {
  const hobby = cardOf("每周玩两次飞盘", "interest", "interests");
  const { chat, sent } = recordedChat();
  const input = { people: [{ label: "甲", card: hobby }], context: frame() };
  await expect(answerFromCards(chat, { ...input, question: "他能教我飞盘吗？" })).rejects.toThrow(
    /依据/u,
  );
  await answerFromCards(chat, { ...input, question: "他有哪些兴趣爱好？" });
  expect(sent).toHaveLength(1);
  expect(sent[0]?.user).toContain(hobby.facts[0]?.text);
});
