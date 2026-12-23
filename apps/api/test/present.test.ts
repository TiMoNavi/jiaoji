import { describe, expect, it } from "vitest";
import {
  coverage,
  credibilityNote,
  present,
  summaryLine,
  templatePresentation,
  verifyPresentation,
} from "@jiaoji/match";
import type { Archetype, CardFact, MatchCard, Pick } from "@jiaoji/match";

const facts: CardFact[] = [
  {
    id: "f1",
    role: "evidence",
    block: "projects",
    text: "把目标检测模型蒸馏后部署到边缘设备，解决过小目标漏检",
  },
  { id: "f2", role: "offer", block: "offers", text: "擅长 PyTorch 和模型压缩" },
  { id: "f9", role: "offer", block: "offers", text: "没被引用的事实：会做饭" },
];
const card: MatchCard = { userId: "u1", eventId: "e1", facts };
const dim = (level: number, ...ids: string[]) => ({
  level,
  facts: ids,
  askerFacts: [] as string[],
  claim: "",
  quote: "",
});
const angle: Archetype = {
  id: "a1",
  label: "直接对口",
  description: "",
  concepts: [],
  criteria: [
    { id: "c1", text: "做过目标检测并部署到边缘设备", importance: "must" },
    { id: "c2", text: "拿过相关比赛的奖", importance: "important" },
  ],
};
const pick = {
  userId: "u1",
  angle: "a1",
  fit: "direct",
  score: 0.9,
  verified: {
    candidate: "u1",
    reasoning: "",
    fits: [
      { criterion: "c1", ...dim(3, "f1"), quote: "把目标检测模型蒸馏后部署到边缘设备" },
      { criterion: "c2", ...dim(0) },
    ],
    credibility: dim(1, "f2"),
    opener: "",
    claims: { total: 2, passed: 2 },
  },
} as Pick;
const good = {
  headline: "你要把大模型压到边缘端，TA 做过目标检测模型的蒸馏和边缘部署。",
  evidence: [{ fact: "f1", quote: "把目标检测模型蒸馏后部署到边缘设备" }],
  caveat: "资料里没有写具体的推理速度。",
  opener: "看到你蒸馏过目标检测模型，我们想请教小目标漏检怎么处理。",
};
const allowed = [facts[0]!, facts[1]!];

describe("推荐文案的校验", () => {
  it("摘录逐字出现在被引用的事实里才通过", () => {
    const ok = verifyPresentation(good, allowed);
    expect(ok?.source).toBe("model");
    expect(ok?.evidence).toEqual([{ factId: "f1", quote: "把目标检测模型蒸馏后部署到边缘设备" }]);
  });

  it("编造的摘录、没被引用的事实、黑话都不通过", () => {
    const fake = { ...good, evidence: [{ fact: "f1", quote: "在华为主导过十亿级模型的压缩" }] };
    expect(verifyPresentation(fake, allowed)).toBeUndefined();
    const notCited = { ...good, evidence: [{ fact: "f9", quote: "没被引用的事实：会做饭" }] };
    expect(verifyPresentation(notCited, allowed)).toBeUndefined();
    expect(verifyPresentation({ ...good, headline: "解决维度得分很高" }, allowed)).toBeUndefined();
    expect(verifyPresentation(null, allowed)).toBeUndefined();
  });

  it("允许摘录里的空白不同", () => {
    const spaced = {
      ...good,
      evidence: [{ fact: "f1", quote: "把目标检测 模型蒸馏后部署到边缘设备" }],
    };
    expect(verifyPresentation(spaced, allowed)?.evidence).toHaveLength(1);
  });

  it("模型输出不合格或抛错时退回模板，不带编造内容", async () => {
    const intent = { goal: "压缩模型", helpKind: "" };
    const bad = await present(
      { write: async () => ({ headline: "很强" }) },
      { query: "q", intent, pick, card, angle },
    );
    expect(bad.source).toBe("template");
    // 模板也有内容：原文摘录 + 没写到的标准 + 实力只有自述的提醒；人不会因为文案不过关而消失
    expect(bad.evidence[0]!.factId).toBe("f1");
    expect(bad.headline).toContain("把目标检测模型蒸馏后部署到边缘设备");
    expect(bad.evidence[0]!.quote).toContain("把目标检测模型蒸馏后部署到边缘设备");
    expect(bad.caveat).toContain("拿过相关比赛的奖");
    expect(bad.caveat).toContain("自述");
    const thrown = await present(
      { write: () => Promise.reject(new Error("x")) },
      { query: "q", intent, pick, card },
    );
    expect(thrown).toEqual(templatePresentation(pick, card));
    const fine = await present({ write: async () => good }, { query: "q", intent, pick, card });
    expect(fine.source).toBe("model");
    // 对口程度和实力提醒由代码给出，不听模型自己说
    expect(fine.fit).toBe("direct");
    expect(fine.caveat).toContain("自述");
  });

  it("开头如实说有没有人对上；对照结果逐条给出", () => {
    expect(summaryLine([])).toContain("暂时没有");
    // 没有人完全写到时不说“没有人满足”，而是说比较接近、值得聊聊
    expect(summaryLine([{ fit: "partial" }])).toContain("值得先聊聊看");
    expect(summaryLine([{ fit: "partial" }])).not.toContain("没有人满足");
    expect(summaryLine([{ fit: "direct" }])).toContain("挑了 1 位");
    expect(coverage(pick, angle)).toEqual([
      {
        text: "做过目标检测并部署到边缘设备",
        importance: "must",
        level: 3,
        quote: "把目标检测模型蒸馏后部署到边缘设备",
      },
      { text: "拿过相关比赛的奖", importance: "important", level: 0 },
    ]);
    expect(credibilityNote(pick)).toContain("自述");
    const proven = { ...pick, verified: { ...pick.verified, credibility: dim(2, "f2") } } as Pick;
    expect(credibilityNote(proven)).toBe("");
  });

  it("核对出没有依据的说法时重写一次，重写后仍不行就退回模板", async () => {
    const intent = { goal: "压缩模型", helpKind: "" };
    const inputs: (readonly string[] | undefined)[] = [];
    const fixed = await present(
      {
        write: async (input) => {
          inputs.push(input.feedback);
          return inputs.length === 1 ? { ...good, headline: "TA 也在学蒸馏。" } : good;
        },
        check: async (_input, draft) =>
          draft.headline.includes("也在学") ? ["TA 也在学蒸馏"] : [],
      },
      { query: "q", intent, pick, card },
    );
    expect(fixed.headline).toBe(good.headline);
    expect(inputs).toEqual([[], ["TA 也在学蒸馏"]]);
    const stubborn = await present(
      { write: async () => good, check: async () => ["编造的说法"] },
      { query: "q", intent, pick, card },
    );
    expect(stubborn.source).toBe("template");
  });
});
