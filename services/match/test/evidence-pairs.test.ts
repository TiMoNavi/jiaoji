import { expect, it } from "vitest";
import { expectMember } from "./fixtures/ordinary-member";
import { ProfileCandidate } from "@jiaoji/schema";
import { judgePair } from "../src/evidence";
import { pairInput } from "./fixtures/evidence-input";
import { mutualPairs } from "./fixtures/mutual-pairs";

it("固定二十对来自五类活动，按人工标准分开统计资格和方向", () => {
  const expected = mutualPairs.map((pair) => pair.expected);
  expect(expected).toHaveLength(20);
  expect(new Set(mutualPairs.map((pair) => pair.number)).size).toBe(20);
  expect(expected.filter((value) => value === "mutual")).toHaveLength(8);
  expect(expected.filter((value) => value === "help")).toHaveLength(5);
  expect(expected.filter((value) => value === "unmatched")).toHaveLength(4);
  expect(expected.filter((value) => value === "ineligible")).toHaveLength(3);
});

it.each(mutualPairs)("第 $number 对 · $why", (sample) => {
  const input = pairInput(sample);
  for (const side of [input.viewer, input.candidate]) {
    if (side.profile) ProfileCandidate.parse(side.profile);
  }
  const { status, card } = judgePair(input);
  if (sample.expected === "unmatched") return expectMember(input);
  if (!sample.proof) {
    expect(status).toBe(sample.expected);
    expect(card).toBeNull();
    return;
  }
  expect(status).toBe("matched");
  expect(card?.kind).toBe(sample.expected);
  expect(card?.reason).toContain(sample.proof.candidate);
  expect(card?.fact_ids).toEqual([input.candidate.profile!.cite[0]!.id]);
  if (sample.proof.viewer) {
    expect(card?.reason).toContain(sample.proof.viewer);
    expect(card?.viewer_fact_ids).toEqual([input.viewer.profile!.cite[0]!.id]);
  } else {
    expect(card?.viewer_fact_ids).toEqual([]);
    expect(card?.reason).not.toContain(sample.viewer.fact);
  }
});

it.each(mutualPairs)("交换方向需独立复核第 $number 对", (sample) => {
  const input = pairInput(sample);
  const reverse = judgePair({ ...input, candidate: input.viewer, viewer: input.candidate });
  if (sample.expected === "ineligible") {
    expect(reverse.status).toBe("ineligible");
  } else if (sample.expected === "mutual") {
    expect(reverse.card?.kind).toBe("mutual");
    expect(reverse.card?.reason).toContain(sample.proof!.viewer);
  } else if (!sample.candidate.privateNeed) {
    expectMember({ ...input, candidate: input.viewer, viewer: input.candidate });
  } else {
    expect(reverse.card?.fact_ids).toEqual([input.viewer.profile!.cite[0]!.id]);
  }
});
