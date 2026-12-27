import { expect, it } from "vitest";
import { InMemoryExposure } from "../src/exposure";
import { createMatchModels, createPresenter, type ChatFn } from "../src/models";
import { find } from "../src/pipeline";
import { present } from "../src/present";
import type { Archetype, CardFact, MatchContext } from "../src/types";
import { cardOf, frame, scenes, viewerId } from "./fixtures/match-context";

const question = "谁能教我维修车闸？";
const shared = "我们有没有相同的爱好";
const hiking = "周末喜欢沿着郊区步道徒步";
const walking = "假期喜欢在山间栈道徒步";
const mechanic = "教过同学排查自行车刹车故障并修复断线";

function angle(id: string, label: string, text: string): Archetype {
  return {
    id,
    label,
    description: label,
    concepts: [],
    criteria: [{ id: "e", text, importance: "must" }],
  };
}

function response(user: string, options: Options) {
  const candidate = /<candidate id="([^"]+)">([\s\S]*?)<\/candidate>/u.exec(user);
  const own = /<asker>\s*<fact id="([^"]+)"/u.exec(user)?.[1];
  const record = /<fact id="([^"]+)"[^>]*>([^<]+)/u.exec(
    candidate?.[2] ?? user.split("<ta>").at(-1)!,
  );
  if (!record) throw new Error("没有本次可核对的依据");
  const [, fact, quote] = record;
  if (!candidate) {
    const headline = options.exaggerated ? "TA 可以当你的私人教练。" : "你们都喜欢徒步。";
    return { headline, evidence: [{ fact, quote }] };
  }
  const askerFacts = own ? [options.fabricated ? "unknown" : own] : [];
  const cited = own && options.wrongQuote ? "根本没有这行内容" : quote;
  const fit = { criterion: "e", level: 2, facts: [fact], askerFacts, quote: cited };
  return [{ candidate: candidate[1], fits: [fit] }];
}

type Options = {
  context?: MatchContext;
  secondary?: string;
  denied?: string;
  fabricated?: boolean;
  foreign?: boolean;
  exaggerated?: boolean;
  wrongQuote?: boolean;
  revokeOwn?: boolean;
  samePerson?: boolean;
};

function buildFixture(options: Options) {
  const helper = cardOf(mechanic);
  const peer = cardOf(walking, "interest", "hobbies");
  if (options.foreign) peer.eventId = "另一场";
  if (options.samePerson) peer.userId = helper.userId;
  const asker = { ...cardOf(hiking, "interest", "hobbies"), userId: viewerId };
  peer.facts.push(
    { id: "private", text: "秘密的项目合作愿望", block: "seeking", role: "seek" },
    { id: "purchase", text: "打算采购二十台设备", block: "hobbies", role: "interest" },
  );
  const angles = [
    angle("fix", "有维修经验", "是否教过自行车维修"),
    angle("chat", "兴趣相近", options.secondary ?? shared),
  ];
  const prompts: string[] = [];
  const chat: ChatFn = async ({ label, user }) => {
    prompts.push(user);
    if (label === "意图理解")
      return { content: JSON.stringify({ status: "ok", intent: { goal: question } }) };
    if (label === "需求推理") return { content: JSON.stringify(angles) };
    if (label === "文案核对") return { content: JSON.stringify({ unsupported: [] }) };
    return { content: JSON.stringify(response(user, options)) };
  };
  return { helper, peer, asker, angles, prompts, chat };
}

async function search(options: Options) {
  const fixture = buildFixture(options);
  const { chat, asker, helper, peer } = fixture;
  const isCitable = (fact: CardFact) => {
    if (
      options.revokeOwn &&
      fact.text === hiking &&
      fixture.prompts.some((body) => body.includes(walking))
    )
      return false;
    return fact.text !== options.denied;
  };
  const result = await find({
    query: question,
    asker,
    askerId: viewerId,
    isCitable,
    context: options.context,
    now: 0,
    ledger: new InMemoryExposure(0),
    models: createMatchModels(chat),
    recall: {
      async candidates() {
        return [
          { card: helper, archetype: "fix" },
          { card: peer, archetype: "fix" },
          { card: peer, archetype: "chat" },
        ];
      },
    },
  });
  if (result.status === "clarify") throw new Error("维修问题已明确");
  return { ...result, ...fixture };
}

it.each([undefined, frame(scenes[18])])(
  "独立的共同爱好不会被主问题误删，也不能给能力背书",
  async (context) => {
    const { picks, prompts, helper, peer, asker } = await search({ context });
    expect(picks.map((pick) => pick.userId)).toEqual([helper.userId, peer.userId]);
    expect(picks.map((pick) => pick.angle)).toEqual(["fix", "chat"]);
    expect(picks[0]!.verified.fits[0]?.quote).toBe(mechanic);
    expect(picks[1]!.verified.fits[0]).toMatchObject({
      quote: walking,
      askerFacts: [asker.facts[0]!.id],
      facts: [peer.facts[0]!.id],
    });
    const primary = prompts.find((prompt) => prompt.includes(mechanic))!;
    expect(primary).not.toContain(hiking);
    expect(primary).not.toContain(walking);
    expect(prompts.join("")).not.toContain("秘密的项目合作愿望");
    if (context) expect(prompts.join("")).not.toContain("采购二十台设备");
  },
);

it("授权收紧、错场、编造自己一侧依据、夹带教学要求时都不能把兴趣当成推荐理由", async () => {
  const context = frame(scenes[18]);
  for (const options of [
    { denied: hiking },
    { denied: walking },
    { foreign: true },
    { fabricated: true },
    { secondary: "有共同兴趣且教过新人" },
  ]) {
    const { picks, helper } = await search({ context, ...options });
    expect(picks.map((pick) => pick.userId)).toEqual([helper.userId]);
  }
});

it("共同爱好写入文案时只用本次双方证据，撤回任一方授权后不能重用", async () => {
  const context = frame(scenes[18]);
  const { picks, intent, angles, asker, peer, chat, prompts } = await search({ context });
  expect(picks).toHaveLength(2);
  const input = {
    query: question,
    context,
    intent,
    pick: picks[1]!,
    angle: angles[1],
    asker,
    card: peer,
  };
  const presenter = createPresenter(chat);
  const text = await present(presenter, input);
  expect(text.source).toBe("model");
  expect(text.evidence[0]?.quote).toBe(walking);
  const count = prompts.length;
  for (const text of [hiking, walking]) {
    await expect(
      present(presenter, { ...input, isCitable: (fact) => fact.text !== text }),
    ).rejects.toThrow(/依据|引用|授权/u);
  }
  expect(prompts).toHaveLength(count);
});

it("同一个人可从两个方向召回，兴趣不会冲掉已核对的排障经验分", async () => {
  const context = frame(scenes[2]);
  const reference = await search({ context });
  const same = await search({ context, samePerson: true });
  expect(same.picks).toHaveLength(1);
  expect(same.picks[0]?.angle).toBe("fix");
  expect(same.picks[0]?.score).toBe(reference.picks[0]?.score);
});

it("评估期间撤销提问人兴趣的授权或提供错误摘录时不展示同好", async () => {
  const context = frame(scenes[18]);
  for (const option of [{ revokeOwn: true }, { wrongQuote: true }]) {
    const { picks, helper } = await search({ context, ...option });
    expect(picks.map((pick) => pick.userId)).toEqual([helper.userId]);
  }
});

it("即使模型错误地把同好写成教练且核对通过，也不把声明交给读者", async () => {
  const context = frame(scenes[18]);
  const { picks, intent, angles, asker, peer, chat } = await search({ context, exaggerated: true });
  const result = await present(createPresenter(chat), {
    query: question,
    context,
    intent,
    pick: picks[1]!,
    angle: angles[1],
    asker,
    card: peer,
  });
  expect(result.source).toBe("template");
  expect(result.headline).not.toContain("教练");
  expect(result.evidence[0]?.quote).toBe(walking);
});
