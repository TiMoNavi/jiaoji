import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { encode } from "../src/refresh/payload";
import { sample } from "./fixtures/refresh";

it("预热保留靠前的二十位候选，优先级和版本均不改动", () => {
  const event = randomUUID(),
    viewer = randomUUID();
  const batch = Array.from({ length: 300 }, () => sample(event, viewer, randomUUID()));
  const rows = batch.flatMap((item) => item.candidates);
  rows[0]!.priority = 0;
  const [content, ...ids] = encode(event, viewer, {
    phaseId: null,
    phaseVersion: 7,
    candidates: rows,
  });
  expect(ids).toEqual(rows.slice(0, 20).map((row) => row.userId));
  expect(JSON.parse(content!)).toEqual({
    phaseId: null,
    phaseVersion: 7,
    candidates: rows.slice(0, 20),
  });
});

it("同人、重复人选、错场、错查看者、冒用候选、非法优先级和时段文字都不能入缓存", () => {
  const event = randomUUID(),
    viewer = randomUUID(),
    person = randomUUID();
  const right = sample(event, viewer, person);
  const candidate = right.candidates[0]!;
  for (const row of [
    sample(event, viewer, viewer),
    sample(randomUUID(), viewer, person),
    sample(event, randomUUID(), person),
    { ...right, candidates: [candidate, candidate] },
    { ...right, candidates: [{ ...candidate, userId: randomUUID() }] },
    { ...right, candidates: [{ ...candidate, priority: -1 }] },
    { ...right, phaseId: "不允许存入描述文字" },
  ]) {
    expect(() => encode(event, viewer, row)).toThrow("推荐");
  }
});
