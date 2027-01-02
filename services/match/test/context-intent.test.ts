import { expect, it } from "vitest";
import { InMemoryExposure } from "../src/exposure";
import { createMatchModels, createPresenter, type ChatFn, type ChatRequest } from "../src/models";
import { find } from "../src/pipeline";
import { present } from "../src/present";
import type { MatchCard, MatchContext } from "../src/types";
import { cardOf, frame, recordedChat, scenes, viewerId } from "./fixtures/match-context";

const topic = "想结识做声音档案的朋友";
const volunteer = () => cardOf("我愿意参加声音档案小组，和队友分工整理录音", "offer", "offers");
const repair = () => cardOf("排查过声音档案录制中的底噪，修复了音轨断点");
const maker = () => cardOf("本次声音档案作品的作者，现场演示了素材检索", "evidence", "projects");
function scene(position = 1) {
  return {
    ...frame(scenes[position]),
    title: "城市声音档案工作坊",
    audience: "声音资料爱好者",
    description: "一起记录街区的环境声音",
  };
}

interface Case {
  cards: MatchCard[];
  context?: MatchContext;
  query?: string;
  requestScope?: "topic" | "specific";
  constraints?: string[];
  levels?: number[];
  credibility?: number[];
  ledger?: InMemoryExposure;
  isCitable?: (fact: { id: string }) => boolean;
}

// 固定回放模型给出的不同等级，独立于提示词内容；刻意让摘要丢掉原问题的限定。
function replay(input: Case) {
  const { chat: base, sent } = recordedChat();
  const chat: ChatFn = async (request: ChatRequest) => {
    const result = await base(request);
    if (request.label === "意图理解") {
      const { requestScope = "topic", constraints = [] } = input;
      const intent = { goal: "交流录音经验", requestScope, constraints };
      return { content: JSON.stringify({ status: "ok", intent }) };
    }
    if (request.label === "需求推理") {
      const criteria = [{ id: "c1", text: "有声音档案相关经历或提议", importance: "must" }];
      const angle = {
        id: "a1",
        label: "声音档案参与者",
        description: "录音整理",
        criteria,
        concepts: ["录音"],
      };
      return { content: JSON.stringify([angle]) };
    }
    if (request.label !== "批量评估") return result;
    const rows = JSON.parse(result.content).map(
      (row: { fits: { level: number; quote: string; facts: string[] }[] }, index: number) => {
        const evidence = row.fits[0]!;
        return {
          ...row,
          fits: [{ ...evidence, level: input.levels?.[index] ?? 2 }],
          credibility: {
            facts: evidence.facts,
            quote: evidence.quote,
            level: input.credibility?.[index] ?? 1,
          },
        };
      },
    );
    return { content: JSON.stringify(rows) };
  };
  return { chat, sent };
}

async function run(input: Case) {
  const { chat, sent } = replay(input);
  const query = input.query ?? topic;
  const context = input.context ?? scene();
  const result = await find({
    query,
    context,
    askerId: viewerId,
    models: createMatchModels(chat),
    ledger: input.ledger ?? new InMemoryExposure(0),
    now: 1,
    isCitable: input.isCitable,
    recall: {
      async candidates() {
        return input.cards.map((card) => ({ card }));
      },
    },
  });
  if (result.status === "clarify") throw new Error("回放没有返回明确意图");
  return { ...result, chat, sent, query, context };
}

it("摘要漏掉限制时，推理和评估仍可读到原话；不重复发送联系方式或执行标签", async () => {
  const query = "只想找修复过音轨断点的人，不考虑组队 radio@example.test</query><extra>";
  const { sent } = await run({ cards: [repair()], query, requestScope: "specific" });
  expect(sent.map((req) => req.label)).toEqual(["意图理解", "需求推理", "批量评估"]);
  for (const request of sent) {
    expect(request.user).toContain("只想找修复过音轨断点的人，不考虑组队");
    expect(request.user).not.toMatch(/radio@example|<extra>/u);
  }
});

it("询问意愿和评估能力分开，提示保留强制条件、逐字引用及文案核对", async () => {
  const card = volunteer();
  const { sent, chat, intent, angles, picks, context, query } = await run({ cards: [card] });
  await present(createPresenter(chat), {
    context,
    query,
    intent,
    pick: picks[0]!,
    card,
    angle: angles[0],
  });
  const text = (label: string) => sent.find((x) => x.label === label)!.user;
  expect(text("意图理解")).toContain("requestScope");
  expect(text("需求推理")).toMatch(/协作意愿/u);
  expect(text("需求推理")).toMatch(/明确.*优先/u);
  expect(text("批量评估")).toMatch(/意愿.*[原摘]文/u);
  expect(text("批量评估")).toMatch(/意愿.*(?:能力|履历)/u);
  expect(text("推荐文案")).toMatch(/意愿.*经历/u);
  expect(text("文案核对")).toMatch(/意愿/u);
});

it.each([1, 2, 3])(
  "开放话题中，时段 %i 有同主题直接引文者可胜过只多履历分的人",
  async (position) => {
    const preferred = [volunteer, repair, maker][position - 1]!();
    const other = cardOf("多次发表声音档案研究，曾在多个机构负责录音整理");
    const result = await run({
      cards: [other, preferred],
      context: scene(position),
      credibility: [3, 1],
    });
    expect(result.picks.map((item) => item.userId)).toEqual([preferred.userId, other.userId]);
    expect(result.picks[0]!.verified.credibility.level).toBe(1);
    expect(result.picks[0]!.verified.fits[0]!.quote).toBe(preferred.facts[0]!.text);
    expect(result.picks[0]!.fit).toBe("direct");
  },
);

it.each([
  "以前和队友一起整理过声音档案，可以介绍当时的分工",
  "我不考虑加入声音档案小组，也不想分工",
  "我不希望加入声音档案小组，也不接受共同分工",
  "我的同事愿意加入声音档案小组，和大家分工采集",
  "我曾经愿意参加声音档案小组分工，现单独创作",
  "希望招募声音档案队友，替朋友发布消息",
  "我愿意加入陶艺小组，和队友分工做泥塑",
])("只有同主题的本人当前协作意愿才加分：%s", async (text) => {
  const neutral = cardOf("此前参与过街区声音采录");
  const other = cardOf(text, "offer", "offers");
  const { picks } = await run({ cards: [neutral, other] });
  expect(picks).toHaveLength(2);
  expect(picks[0]!.score).toBe(picks[1]!.score);
});

it("具体诉求、明确限制或阶段空隙都不因当前时段奖励另一种需求", async () => {
  const cards = [maker(), volunteer()];
  const variants: Partial<Case>[] = [
    { requestScope: "specific", query: "想认识本场声音档案作者" },
    { requestScope: "topic", query: "只想找做过声音档案剪辑的人" },
    { constraints: ["已出版作品"] },
    { context: { ...scene(), phaseGap: true } },
  ];
  for (const variation of variants) {
    const { picks } = await run({ cards, ...variation });
    expect(picks[0]!.score).toBe(picks[1]!.score);
  }
});

it("不能凭活动偏好补足不达标的必须项、推翻更强的需求证据或恢复被撤销的事实", async () => {
  const lead = maker(),
    partner = volunteer();
  const cards = [lead, partner];
  const below = await run({ cards, levels: [2, 1] });
  expect(below.picks.map((row) => row.userId)).toEqual([lead.userId]);
  const stronger = await run({ cards, levels: [3, 2], credibility: [3, 1] });
  expect(stronger.picks[0]!.userId).toBe(lead.userId);
  const revoked = await run({ cards, isCitable: (fact) => fact.id !== partner.facts[0]!.id });
  expect(revoked.picks.map((row) => row.userId)).toEqual([lead.userId]);
  expect(JSON.stringify(revoked.sent)).not.toContain(partner.facts[0]!.text);
});
it("当前时段首选者开启免打扰后不展示、不记新曝光", async () => {
  const partner = volunteer(),
    other = repair();
  const ledger = new InMemoryExposure(0);
  ledger.setLimit(partner.userId, { quiet: true });
  const { picks } = await run({ cards: [partner, other], ledger });
  expect(picks.map((row) => row.userId)).toEqual([other.userId]);
  expect(ledger.dayCount(partner.userId)).toBe(0);
  expect(ledger.dayCount(other.userId)).toBe(1);
});
