import { describe, expect, it } from "vitest";
import { RecallIndex, fuse, hybridRecall, tokenize } from "@jiaoji/match";
import type { CardFact, Intent, MatchCard } from "@jiaoji/match";

const fact = (id: string, role: CardFact["role"], text: string): CardFact => ({
  id,
  role,
  block: "offers",
  text,
});
const card = (userId: string, ...facts: CardFact[]): MatchCard => ({
  userId,
  eventId: "e1",
  facts,
});

const cards = [
  card("hw", fact("a", "offer", "做过 STM32 和 ESP32 的固件开发，调过传感器与串口通信")),
  card("web", fact("b", "offer", "前端工程师，熟悉 React 和 TypeScript，做过数据可视化大屏")),
  card("ml", fact("c", "evidence", "把目标检测模型蒸馏后部署到边缘设备，解决过小目标漏检")),
  card("seek", fact("d", "seek", "想找会嵌入式固件开发的人")),
];

describe("分词", () => {
  it("汉字取二元组，字母数字保持整词", () => {
    expect(tokenize("用 Rust 写 STM32 固件")).toEqual(["rust", "stm32", "固件"]);
    expect(tokenize("目标检测")).toEqual(["目标", "标检", "检测"]);
    expect(tokenize("C++ 与 C#")).toEqual(["c++", "c#"]);
  });
});

describe("全文与概念", () => {
  it("BM25 把对口的人排在前面，只看能给和证据", () => {
    const index = new RecallIndex(cards);
    expect(index.bm25("嵌入式固件开发 STM32")[0]!.id).toBe("hw");
    // “想找”里的词不参与召回
    expect(index.bm25("嵌入式固件开发").map((x) => x.id)).not.toContain("seek");
    expect(index.bm25("完全无关的词汇")).toEqual([]);
  });

  it("概念匹配能找到措辞不同、概念相同的人", () => {
    const index = new RecallIndex(
      cards,
      new Map([
        ["ml", ["目标检测", "模型蒸馏", "边缘部署"]],
        ["web", ["数据可视化", "前端开发"]],
      ]),
    );
    const hits = index.conceptMatch(["模型压缩与蒸馏", "边缘端部署"]);
    expect(hits[0]!.id).toBe("ml");
    expect(index.conceptMatch(["区块链"])).toEqual([]);
    expect(new RecallIndex(cards).conceptMatch(["目标检测"])).toEqual([]);
  });
});

describe("融合与召回", () => {
  it("倒数排名融合：多个通道都靠前的人排前", () => {
    const fused = fuse([
      [{ id: "a" }, { id: "b" }],
      [{ id: "b" }, { id: "c" }],
    ]);
    expect([...fused].toSorted((x, y) => y[1] - x[1])[0]![0]).toBe("b");
  });

  const intent = Intent_({ goal: "把大模型压到边缘端跑", helpKind: "做过模型蒸馏的人" });
  const archetypes = [
    {
      id: "a1",
      label: "模型压缩",
      description: "做过目标检测模型蒸馏并部署到边缘设备",
      concepts: ["模型蒸馏", "边缘部署"],
      criteria: [],
    },
  ];

  it("排除自己、仅有需要的人，保留零分候选，标出所属的帮助者类型", async () => {
    const index = new RecallIndex(cards, new Map([["ml", ["模型蒸馏", "边缘部署"]]]));
    const recall = hybridRecall(cards, index);
    const out = await recall.candidates(intent, archetypes, {
      askerId: "ml",
      exclude: new Set(["ml"]),
    });
    expect(out.map((x) => x.card.userId)).not.toContain("ml");
    expect(out.map((x) => x.card.userId).sort()).toEqual(["hw", "web"]);
    const all = await recall.candidates(intent, archetypes, {
      askerId: "x",
      exclude: new Set(),
    });
    expect(all).toHaveLength(3);
    expect(all[0]!.card.userId).toBe("ml");
    expect(all[0]!.archetype).toBe("a1");
  });
});

function Intent_(partial: Pick<Intent, "goal" | "helpKind">): Intent {
  return { constraints: [], layer: "now", exclude: [], ...partial };
}
