import { expect, it, vi } from "vitest";
import { InMemoryExposure } from "../src/exposure";
import { createMatchModels, type ChatFn } from "../src/models";
import { find, type FindInput, type MatchModels } from "../src/pipeline";
import { hybridRecall, RecallIndex } from "../src/recall";
import { Judgment, type Archetype, type MatchCard } from "../src/types";
import { cardOf, frame, viewerId } from "./fixtures/match-context";

function angle(id: string, label: string, description = label): Archetype {
  return {
    id,
    label,
    description,
    concepts: [],
    criteria: [
      { id: "c1", text: label, importance: "must" },
      { id: "c2", text: "有另一条可核对的依据", importance: "important" },
      { id: "c3", text: description, importance: "nice" },
    ],
  };
}

const rooms = [
  {
    query: "想认识做投资的人",
    goal: "从事投资的人",
    text: "天使投资人",
    mixed: "参与过社区小店的财务分析",
    side: "创业者",
    hint: "财务分析",
    minor: "做过木工展架和产品设计",
    bonus: "产品设计",
    unrelated: "写过离线存储模块，组织过访谈",
    other: "活动组织者",
    last: "组织",
  },
  {
    query: "想认识编导同行",
    goal: "从事编导工作",
    text: "纪录片编导",
    mixed: "参加过旧城走访和影像采集",
    side: "社区研究员",
    hint: "旧城走访",
    minor: "整理过街访的录音",
    bonus: "街访",
    unrelated: "给演出团队安排车辆和住宿",
    other: "剧组后勤",
    last: "住宿",
  },
];

type Room = (typeof rooms)[number];
function setup(room: Room) {
  const main = cardOf(room.text, "identity", "about");
  main.facts.push(...cardOf(room.mixed).facts, ...cardOf("喜欢徒步", "interest", "hobbies").facts);
  const minor = cardOf(room.minor);
  const unrelated = cardOf(room.unrelated);
  const angles = [
    angle("main", room.goal, room.bonus),
    angle("side", room.side, room.hint),
    angle("extra", room.other, room.last),
  ];
  return { main, minor, unrelated, angles };
}

// 每批独立解读临时编号。只有在首要角度下才会认出所求的职业，另一个人只中加分项。
function grade(block: string, main: boolean, room: Room, level: number) {
  const records = [...block.matchAll(/<fact id="(r\d+)"[^>]*>([^<]+)/gu)];
  const hit = records.find(([, , text]) => text === room.text || text === room.minor);
  const identity = hit?.[2] === room.text;
  return ["c1", "c2", "c3"].map((criterion) => {
    const use = main && hit && (identity ? criterion === "c1" : criterion === "c3");
    return use
      ? { criterion, level: identity ? level : 1, facts: [hit[1]], quote: hit[2] }
      : { criterion, level: 0 };
  });
}

function simulated(room: Room, angles: Archetype[], level = 2) {
  const batches: string[] = [];
  const chat: ChatFn = async ({ user, label }) => {
    if (label === "意图理解")
      return { content: JSON.stringify({ status: "ok", intent: { goal: room.query } }) };
    if (label === "需求推理") return { content: JSON.stringify(angles) };
    if (label !== "批量评估") throw new Error("本例只执行找人评估");
    batches.push(user);
    const main = user.includes('<angle id="main"');
    const rows = [...user.matchAll(/<candidate id="(c\d+)">([\s\S]*?)<\/candidate>/gu)].map(
      ([, candidate, body]) => ({ candidate, fits: grade(body!, main, room, level) }),
    );
    return { content: JSON.stringify(rows) };
  };
  return { models: createMatchModels(chat), batches };
}

function request(query: string, cards: MatchCard[], models: MatchModels): FindInput {
  return {
    askerId: viewerId,
    context: frame(),
    query,
    models,
    now: 0,
    recall: hybridRecall(cards, new RecallIndex(cards)),
    ledger: new InMemoryExposure(0),
  };
}

it.each(rooms)("三人三角度，调换名单和补充角度也能找到 $text", async (room) => {
  const { main, minor, unrelated, angles } = setup(room);
  for (const reversed of [false, true]) {
    const cards = reversed ? [unrelated, minor, main] : [main, minor, unrelated];
    const alternatives = reversed ? [angles[0]!, angles[2]!, angles[1]!] : angles;
    const { models, batches } = simulated(room, alternatives);
    const result = await find(request(room.query, cards, models));
    if (result.status === "clarify") throw new Error("需求已明确");
    expect(batches[0]).toContain('<angle id="main"');
    for (const person of cards) expect(batches[0]).toContain(person.facts[0]!.text);
    expect(batches).toHaveLength(2);
    expect(batches[1]).toContain('<angle id="extra"');
    expect(batches[1]).toContain(room.unrelated);
    expect(batches[1]).not.toContain(room.text);
    expect(result.picks.map((pick) => pick.userId)).toEqual([main.userId]);
    expect(result.picks[0]!.verified.fits[0]?.quote).toBe(room.text);
    expect(result.solved).toBe(true);
    expect(result.metrics).toMatchObject({ candidates: 3, judged: 3, batches: 2 });
  }
});

it("只有自述和一项加分时，补充角度全零也不能抹去主评里的原话", async () => {
  const room = rooms[0]!;
  const { main, minor, unrelated, angles } = setup(room);
  const { models, batches } = simulated(room, angles, 1);
  const result = await find(request(room.query, [minor, unrelated, main], models));
  if (result.status === "clarify") throw new Error("需求已明确");
  expect(batches).toHaveLength(3);
  expect(result.solved).toBe(false);
  expect(result.picks.map((p) => p.userId)).toEqual([main.userId, minor.userId]);
  expect(result.picks[0]).toMatchObject({ angle: "main", fit: "weak" });
});

function forced(cards: MatchCard[], evaluate: MatchModels["evaluate"]) {
  const angles = [
    angle("main", "同领域的同行"),
    angle("reserve", "另一种合作"),
    angle("third", "下一类人"),
  ];
  const models: MatchModels = {
    understand: async () => ({
      status: "ok",
      intent: { goal: "认识同行", layer: "now", constraints: [], exclude: [], helpKind: "" },
    }),
    reason: async () => angles,
    evaluate,
  };
  const input = request("想认识几位同行", cards, models);
  input.recall = {
    candidates: async () =>
      cards.flatMap((card) => [
        { card, archetype: "reserve" },
        { card, archetype: "third" },
      ]),
  };
  return input;
}

function rated(entry: { alias: string; card: MatchCard }, level = 2) {
  const fact = entry.card.facts[0]!;
  return Judgment.parse({
    candidate: entry.alias,
    fits: [{ criterion: "c1", level, facts: [fact.id], quote: fact.text }],
  });
}

it("只写身份的人和跨桶重复者都先评主需求，同一人至多一次补评且只记一次曝光", async () => {
  const direct = cardOf("天使投资人", "identity", "about");
  const alternative = cardOf("在海边做过社区口述史");
  const unknown = cardOf("参加过徒步社团");
  const seen: string[][] = [];
  const input = forced([direct, alternative, unknown], async (_intent, angle, batch) => {
    seen.push([angle.id, ...batch.map((b) => b.card.userId)]);
    const hit = angle.id === "main" ? direct : alternative;
    return batch.filter((row) => row.card.userId === hit.userId).map((row) => rated(row));
  });
  const result = await find(input);
  if (result.status === "clarify") throw new Error("需求已明确");
  expect(seen).toEqual([
    ["main", direct.userId, alternative.userId, unknown.userId],
    ["reserve", alternative.userId, unknown.userId],
  ]);
  expect(result.picks.map((p) => p.angle)).toEqual(["main", "reserve"]);
  expect(input.ledger.windowCount(direct.userId)).toBe(1);
  expect(input.ledger.windowCount(alternative.userId)).toBe(1);
  expect(input.ledger.windowCount(unknown.userId)).toBe(0);
});

it.each([false, true])("主评和补评每批最多八人，同时最多四批，主评全中 %s", async (matched) => {
  const cards = Array.from({ length: 42 }, (_, i) => cardOf("做过社区花园地图第" + (i + 1) + "版"));
  const aliases: string[] = [];
  const sizes: number[] = [];
  const rounds: string[] = [];
  let active = 0;
  let maximum = 0;
  const input = forced(cards, async (_intent, angle, batch) => {
    maximum = Math.max(maximum, ++active);
    sizes.push(batch.length);
    aliases.push(...batch.map((row) => row.alias));
    rounds.push(angle.id);
    await Promise.resolve();
    active--;
    if (!matched && angle.id === "main") return [];
    return batch.map((row) => rated(row));
  });
  input.batchSize = 22;
  const result = await find(input);
  if (result.status === "clarify") throw new Error("需求已明确");
  const six = [8, 8, 8, 8, 8, 2];
  expect(sizes).toEqual(matched ? six : [...six, ...six]);
  expect(rounds).toEqual(sizes.map((_, index) => (index < 6 ? "main" : "reserve")));
  expect(maximum).toBe(4);
  expect(new Set(aliases).size).toBe(matched ? 42 : 84);
  expect(result.metrics).toMatchObject({ candidates: 42, judged: 42, batches: sizes.length });
});

it("补评前重新核对撤回的原话和免打扰，不接受前一轮临时编号", async () => {
  let withdrawn = false;
  const left = cardOf("写过营地指南");
  const silent = cardOf("熟悉野外营地");
  const stay = cardOf("负责展馆口述史");
  const ledger = new InMemoryExposure(0);
  const input = forced([left, silent, stay], async (_intent, angle, batch) => {
    if (angle.id === "main") {
      expect(batch).toHaveLength(3);
      withdrawn = true;
      ledger.setLimit(silent.userId, { quiet: true });
      return [];
    }
    expect(batch.map((row) => row.card.userId)).toEqual([stay.userId]);
    return [rated({ ...batch[0]!, alias: "c3" })];
  });
  input.ledger = ledger;
  input.isCitable = (_fact, card) => !withdrawn || card.userId !== left.userId;
  const result = await find(input);
  expect(result).toMatchObject({ status: "empty", metrics: { batches: 2, judged: 0 } });
});

it("兴趣角度不能替换同一人获准引用的职业，补评只发双方兴趣", async () => {
  const target = cardOf("物流规划师", "identity", "about");
  target.facts.push(...cardOf("喜欢听蓝调音乐", "interest", "hobbies").facts);
  const asker = { ...cardOf("每周听蓝调演出", "interest", "hobbies"), userId: viewerId };
  const seen: string[] = [];
  const input = forced([target], async (_intent, angle, batch, me, _context, query) => {
    seen.push(angle.id);
    const person = batch[0]!;
    if (angle.id === "main") {
      expect(query).toBe("想认识几位同行");
      expect(person.card.facts).toContainEqual(target.facts[0]);
      expect(me).toBeUndefined();
      return [];
    }
    expect(query).toBeUndefined();
    expect(person.card.facts).toEqual([target.facts[1]]);
    expect(me).toEqual(asker);
    const judgment = rated(person);
    judgment.fits[0]!.askerFacts = [asker.facts[0]!.id];
    return [judgment];
  });
  input.asker = asker;
  const interest = angle("reserve", "共同兴趣");
  interest.criteria = interest.criteria.slice(0, 1);
  input.models.reason = async () => [angle("main", "同行"), interest, angle("third", "另一种合作")];
  const result = await find(input);
  expect(seen).toEqual(["main", "reserve"]);
  expect(result).toMatchObject({
    solved: false,
    picks: [{ userId: target.userId, angle: "reserve" }],
  });
});

it("补评未返回合法数组时不重试，保留已经核实的主需求人选", async () => {
  const room = rooms[0]!;
  const { main, minor, unrelated, angles } = setup(room);
  const { models } = simulated(room, angles);
  let requests = 0;
  const invalid = createMatchModels(async () => {
    requests++;
    return { content: "无法判断" };
  });
  const evaluate: MatchModels["evaluate"] = (...args) =>
    (args[1].id === "main" ? models : invalid).evaluate(...args);
  const result = await find(request(room.query, [unrelated, minor, main], { ...models, evaluate }));
  expect(requests).toBe(1);
  expect(result).toMatchObject({ solved: true, picks: [{ userId: main.userId, angle: "main" }] });
});

it.each([true, false])("同一人按角度分卡也只主评一次，纯兴趣先到 %s", async (first) => {
  const main = cardOf("木工工作坊主理人", "identity", "about");
  const leisure = { ...cardOf("假期喜欢看展览", "interest", "hobbies"), userId: main.userId };
  const cards = first ? [leisure, main] : [main, leisure];
  const input = forced(cards, async (_intent, angle, batch) => {
    expect(angle.id).toBe("main");
    expect(batch.map((row) => row.card)).toEqual([main]);
    return [rated(batch[0]!)];
  });
  const result = await find(input);
  expect(result).toMatchObject({ solved: true, metrics: { candidates: 1, batches: 1 } });
});

it("曝光只接纳补充角度的直接匹配时，不再把主要需求标成已满足", async () => {
  const primary = cardOf("我设计过展台");
  const extra = cardOf("我策划过展览");
  const input = forced([primary, extra], async (_intent, angle, batch) => {
    const target = angle.id === "main" ? primary : extra;
    return batch.filter((row) => row.card.userId === target.userId).map((row) => rated(row));
  });
  input.ledger.recordExposure = async (ids) => {
    expect(ids).toEqual([primary.userId, extra.userId]);
    return [extra.userId];
  };
  const result = await find(input);
  expect(result).toMatchObject({
    solved: false,
    picks: [{ userId: extra.userId, angle: "reserve", fit: "direct" }],
  });
});

it("用户只想找同好时，多批兴趣主评超过补评时限也必须全部评完", async () => {
  const cards = Array.from({ length: 41 }, (_, i) =>
    cardOf("每周玩飞盘" + i, "interest", "hobbies"),
  );
  const seen: string[] = [];
  const input = forced(cards, async (_intent, angle, batch, _asker, _context, _query, signal) => {
    expect(signal).toBeUndefined();
    expect(angle.id).toBe("main");
    await new Promise((resolve) => setTimeout(resolve, 13_000));
    seen.push(...batch.map((row) => row.card.userId));
    return batch.map((row) => rated(row));
  });
  input.query = "想找飞盘玩伴";
  input.models.understand = async () => ({
    status: "ok",
    intent: { goal: input.query, helpKind: "同好", layer: "now", constraints: [], exclude: [] },
  });
  input.models.reason = async () => [angle("main", "飞盘同好"), angle("reserve", "其他合作")];
  vi.useFakeTimers();
  try {
    const result = find(input);
    await vi.advanceTimersByTimeAsync(26_000);
    await expect(result).resolves.toMatchObject({
      solved: true,
      metrics: { candidates: 41, batches: 6 },
    });
    expect(new Set(seen)).toEqual(new Set(cards.map((card) => card.userId)));
  } finally {
    vi.useRealTimers();
  }
});
