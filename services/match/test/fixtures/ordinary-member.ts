import { expect } from "vitest";
import { judgePair, recheckPair, snapshotFor, type PairInput } from "../../src/evidence";

// 缺少证据仍可展示。核对这张卡完全没有“能帮忙、互补、同好”结论，也未摘掉原话限制。
export function expectMember(input: PairInput) {
  const { card, priority } = judgePair(input);
  expect(card).toMatchObject({ kind: "member", viewer_fact_ids: [] });
  expect(priority).toBeLessThan(2);
  expect(card!.reason.length).toBeLessThanOrEqual(30);
  expect(recheckPair(input, snapshotFor(input))).toEqual(card);
  expect(card!.fact_ids.length).toBeLessThanOrEqual(1);
  const [id] = card!.fact_ids;
  if (!id) {
    expect(card!.reason).toBe("TA 也参加了这场活动，可以先看看个人说明书");
    return;
  }
  const fact = input.candidate.profile!.cite.find((item) => item.id === id)!;
  const prefix = fact.role === "interest" ? "TA 的兴趣栏写着" : "TA 写道";
  expect(card!.reason).toBe(prefix + "「" + fact.text + "」");
}
