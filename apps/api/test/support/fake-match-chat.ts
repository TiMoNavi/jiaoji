import type { ChatRequest } from "../../src/match";

/** 按提示词里的标签回话的假模型；同时记录所有发给模型的内容，用来检查联系方式没有进去 */
/** `concepts`：需求推理给出的概念词（召回靠它找人），不给就用 MR 场景那组 */
export function fakeChat(options: { concepts?: string[] } = {}) {
  const sent: ChatRequest[] = [];
  const chat = async (req: ChatRequest) => {
    sent.push(req);
    const text = req.user;
    const factsOf = (block: string) =>
      [...block.matchAll(/<fact id="([^"]+)"([^>]*)>([^<]*)<\/fact>/gu)].map((m) => ({
        id: m[1]!,
        role: /role="([^"]+)"/u.exec(m[2]!)?.[1] ?? "",
        text: m[3]!,
      }));
    /** 评估只认“能给”和“证据”：有的话取第一条，没有就取第一条（封面等身份信息排在前面也不影响） */
    const evidenceOf = (facts: ReturnType<typeof factsOf>) =>
      facts.find((f) => f.role === "offer" || f.role === "evidence") ?? facts[0]!;
    switch (req.label) {
      case "意图理解":
        return {
          content: JSON.stringify({
            status: "ok",
            intent: { goal: "找强力的 MR 队友拿奖", helpKind: "队友" },
          }),
        };
      case "需求推理":
        return {
          content: JSON.stringify([
            {
              id: "a1",
              label: "补你缺的",
              description: "有奖项的算法或设计队友",
              concepts: options.concepts ?? ["算法", "设计", "获奖"],
              criteria: [
                { id: "c1", text: "有可核对的获奖或成果", importance: "must" },
                { id: "c2", text: "技能能补上 MR 的短板", importance: "important" },
              ],
            },
          ]),
        };
      case "批量评估": {
        const candidates = [...text.matchAll(/<candidate id="([^"]+)">([\s\S]*?)<\/candidate>/gu)];
        return {
          content: JSON.stringify(
            candidates.map(([, alias, body]) => {
              const first = evidenceOf(factsOf(body!));
              return {
                candidate: alias,
                reasoning: "",
                fits: [
                  {
                    criterion: "c1",
                    level: 2,
                    facts: [first.id],
                    claim: "x",
                    quote: first.text.slice(0, 8),
                  },
                  {
                    criterion: "c2",
                    level: 2,
                    facts: [first.id],
                    claim: "x",
                    quote: first.text.slice(0, 8),
                  },
                ],
                credibility: {
                  level: 2,
                  facts: [first.id],
                  claim: "x",
                  quote: first.text.slice(0, 8),
                },
                opener: "",
              };
            }),
          ),
        };
      }
      case "推荐文案": {
        const ta = text.slice(text.indexOf("<ta>"));
        const first = evidenceOf(factsOf(ta));
        return {
          content: JSON.stringify({
            headline: "TA 有可核对的成果，正好补你的短板。",
            evidence: [{ fact: first.id, quote: first.text.slice(0, 8) }],
            caveat: "有获奖记录；具体分工聊了才知道。",
            opener: "看到你的作品，想聊聊组队。",
          }),
        };
      }
      case "文案核对":
        return { content: JSON.stringify({ unsupported: [] }) };
      case "追问回答":
        return { content: "TA 写了 Unity 和 Meta XR SDK，适合带你做 MR 的实现。" };
      case "自我介绍":
        return { content: JSON.stringify([{ role: "offer", text: "擅长做 MR" }]) };
      default:
        throw new Error(`未预期的调用：${req.label}`);
    }
  };
  return { chat, sent };
}

