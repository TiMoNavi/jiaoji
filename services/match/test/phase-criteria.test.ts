import { expect, it } from "vitest";
import { find } from "../src/pipeline";
import { InMemoryExposure } from "../src/exposure";
import { createMatchModels, type ChatFn } from "../src/models";
import { cardOf, frame, recordedChat, scenes, viewerId } from "./fixtures/match-context";

// 重放模型把时段理解成“必须有从业经历”、拿一般作品当排障能力的偏差。
// 用另一场活动验证判断标准。模型仍逐条确认资料、给等级和引文。
const subject = "城市声景";
const request = "我想结识做城市声景的人";
const cards = [
  cardOf("愿意加入城市声景小队，和队友分工录音", "offer", "offers"),
  cardOf("排查过城市声景的底噪，修复了断点"),
  cardOf("本场作品《城市声景》的作者，演示了录音管理", "evidence", "projects"),
];

function conversation(stage: number, constraints: string[] = []) {
  const context = { ...frame(scenes[stage]), title: "街角的城市声景" };
  const { chat: base, sent } = recordedChat();
  const chat: ChatFn = async (call) => {
    const result = await base(call);
    const parsed = JSON.parse(result.content);
    if (call.label === "意图理解")
      return {
        content: JSON.stringify({
          status: "ok",
          intent: { goal: "认识有从业经验的人", requestScope: "specific", constraints },
        }),
      };
    if (call.label === "需求推理") {
      parsed[0].criteria = [
        { id: "c1", importance: "must", text: "有相关经验" },
        { id: "c2", importance: "must", text: "已经发表独立作品" },
      ];
      return { content: JSON.stringify(parsed) };
    }
    if (call.label !== "批量评估") return result;
    const primary = call.user.match(/<criterion [^>]+>(.*?)<\/criterion>/u)?.[1] ?? "";
    const intended = [/意愿|愿意/u, /排查|排障|修复/u, /署名|作者/u].findIndex((pattern) =>
      pattern.test(primary),
    );
    const rows = parsed.map((row: { fits: { level: number }[] }, i: number) => {
      row.fits[0]!.level = i === intended ? 2 : 1;
      return row;
    });
    return { content: JSON.stringify(rows) };
  };
  return { context, chat, sent };
}

async function simulate(stage: number, query = request, constraints?: string[]) {
  const { context, chat, sent } = conversation(stage, constraints);
  const result = await find({
    context,
    query,
    askerId: viewerId,
    models: createMatchModels(chat),
    recall: {
      async candidates() {
        return cards.map((card) => ({ card }));
      },
    },
    ledger: new InMemoryExposure(0),
    now: 1,
  });
  if (result.status === "clarify") throw Error("话题明确");
  return { ...result, sent };
}

it.each([1, 2, 3])(
  "仅指明活动主题时，以第 %i 段对应的事实提问，禁止模型附加履历门槛",
  async (stage) => {
    const result = await simulate(stage);
    const primary = result.angles[0]!;
    expect(primary.criteria.map((c) => c.importance)).toEqual(["must"]);
    expect(primary.criteria[0]!.text).toContain(subject);
    expect(result.picks[0]!.userId).toBe(cards[stage - 1]!.userId);
    expect(result.picks[0]!.fit).toBe("direct");
    expect(result.picks[0]!.verified.fits[0]!.quote).toBe(cards[stage - 1]!.facts[0]!.text);
    expect(result.sent.filter((r) => r.label === "批量评估")).toHaveLength(1);
  },
);

it.each([
  "我想结识做过城市声景的人",
  "我想认识做城市声景的导师",
  "我想认识做城市声景的人，只要有发表经历的",
  "我想结识做木雕的人",
  "只想找能排查底噪的人",
  "我不想结识做城市声景的人",
])("话题之外或已有具体要求时不改写原条件：%s", async (text) => {
  const result = await simulate(1, text);
  expect(result.angles[0]!.criteria.map((row) => row.text)).toEqual([
    "有相关经验",
    "已经发表独立作品",
  ]);
});
it("保留独立条件，过渡期或无对应时段不制造偏好", async () => {
  for (const result of [
    await simulate(1, request, ["要拿过奖"]),
    await simulate(0),
    await simulate(4),
  ])
    expect(result.angles[0]!.criteria).toHaveLength(2);
});
