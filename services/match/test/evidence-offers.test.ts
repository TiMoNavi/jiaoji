import { expect, it } from "vitest";
import { judgePair } from "../src/evidence";
import { needs, pairOf, side } from "./fixtures/evidence-input";

const line = "帮你看路径草图，找出容易走错的路口";
const request = "帮忙看路径草图，找出容易走错的路口";
function testPair(privateNeed = false) {
  const pair = pairOf("调试室内定位漂移", "在《拐角导航》中调试过室内定位漂移");
  pair.viewer = side({ name: "林禾", role: "offer", fact: line, need: "调试室内定位漂移" });
  pair.candidate.needs = needs(request, privateNeed);
  return pair;
}

it("快填中明确写给他人的帮助也可构成另一方向的证据", () => {
  const { card } = judgePair(testPair());
  expect(card?.kind).toBe("mutual");
  expect(card?.reason).toContain(line);
  expect(card?.reason).not.toContain(request);
});

it("另一方的需要私密时不泄露反向证据或暗示", () => {
  const { card } = judgePair(testPair(true));
  expect(card?.kind).toBe("help");
  expect(card?.reason).not.toContain(line);
  expect(card?.reason).not.toContain("也能帮到");
  expect(card?.viewer_fact_ids).toEqual([]);
});

it.each([
  ["帮你看路径草图", "evidence"],
  ["帮我看路径草图", "offer"],
  ["帮你看路径草图只是想法", "offer"],
  ["帮你看路径草图？", "offer"],
  ["帮你看路径草图的人在哪里", "offer"],
  ["帮你看路径草图，现在没空", "offer"],
  ["帮你看路径草图，我还在学", "offer"],
  ["帮你看路径草图，但我不会", "offer"],
  ["想找能帮你看路径草图的人", "offer"],
] as const)("不把无明确承诺的内容当供给 %s", (text, role) => {
  expect(judgePair(pairOf(request, text, role)).card).toBeNull();
});

it("出借、招募或教学有独立条件，不因当事人表达愿意帮忙而放宽", () => {
  expect(judgePair(pairOf("借望远镜", "帮你调试望远镜", "offer")).card).toBeNull();
  expect(judgePair(pairOf("路径草图导师", line, "offer")).card).toBeNull();
});
