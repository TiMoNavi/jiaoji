import { expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { createMatchService, MemorySessions } from "../src/service";
import type { ChatFn, ChatRequest } from "../src/models";
import { dialogue, owner } from "./fixtures/dialogue-service";
import { author, eventId } from "./fixtures/match-context";

function twoPeople() {
  const d = dialogue();
  const other = author();
  d.state.cards.push(other);
  d.state.profiles.set(other.userId, { id: other.userId, name: "纸鸢", tagline: "室内导览" });
  return { ...d, ids: d.state.cards.map((card) => card.userId) };
}

const onlyFacts = "请只根据资料说说第一位具体做过什么？";

it("写回答和核对时名单顺序与事实分组保持一致，不能把第二位的作品放到第一位名下", async () => {
  const { service, ids, sent, state } = twoPeople();
  await service.askAbout(owner, ids, "请比较段小槐和纸鸢做过什么？");
  expect(sent.map((r) => r.label)).toEqual(["追问回答", "文案核对"]);
  for (const req of sent) {
    const blocks = [...req.user.matchAll(/<ta name="第(\d+)位">([\s\S]*?)<\/ta>/gu)];
    expect(blocks.map((row) => row[1])).toEqual(["1", "2"]);
    for (const [i, block] of blocks.entries()) {
      expect(block[2]).toContain(state.cards[i]!.facts[0]!.text);
      expect(block[2]).not.toContain(state.cards[1 - i]!.facts[0]!.text);
    }
    expect(req.user).not.toMatch(/段小槐|纸鸢/u);
  }
  expect(sent[1]!.user).toMatch(/不能.*(?:串|挪|混)|错人/u);
});

it("其中一位失效就要求重选，不能悄悄把第二位改成第一位", async () => {
  const { service, sent, ids } = twoPeople();
  await expect(service.askAbout(owner, [randomUUID(), ids[1]!], onlyFacts)).rejects.toThrow(
    /权限|变化|重新/u,
  );
  expect(sent).toHaveLength(0);
});

function attempt(failures: number) {
  const { data, ids, state } = twoPeople();
  const reqs: ChatRequest[] = [];
  let count = 0;
  const invented = "在医学大会拿到奖项";
  const original = state.cards[0]!.facts[0]!.text;
  const chat: ChatFn = async (req) => {
    reqs.push(req);
    if (req.label === "追问回答") return { content: count < failures ? invented : original };
    if (req.label !== "文案核对") throw Error("多余调用");
    return { content: JSON.stringify({ unsupported: count++ < failures ? [invented] : [] }) };
  };
  const service = createMatchService({
    data,
    chat,
    sessions: new MemorySessions(),
    resolveEvent: async () => eventId,
    eventContext: async () => state.event,
  });
  return { ask: () => service.askAbout(owner, [ids[0]!], onlyFacts), reqs, invented, original };
}
it("仅核对经历时不强制补开场或邀请，核对拒绝后只用更正并重新核实的回答", async () => {
  const { ask, reqs, invented, original } = attempt(1);
  expect(await ask()).toEqual({ answer: original, grounded: true });
  expect(reqs).toHaveLength(4);
  expect(reqs[0]!.user).toContain("只问事实");
  expect(reqs[0]!.user).not.toContain("结尾给一句行动建议");
  expect(reqs[2]!.user).toContain(invented);
});
it("两次都没有依据只返回允许引用的原句", async () => {
  const { ask, reqs, invented, original } = attempt(2);
  const result = await ask();
  expect(result.grounded).toBe(false);
  expect(reqs).toHaveLength(4);
  expect(result.answer).toContain(original);
  expect(result.answer).not.toContain(invented);
});
