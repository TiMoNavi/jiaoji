import { expect, it } from "vitest";
import { judgePair, recheckPair, snapshotFor } from "../src/evidence";
import { fact, needs, workshopOffer } from "./fixtures/evidence-input";

it.each(["skill", "funding", "network", "data", "time", "experience", "job"] as const)(
  "供给标为 %s 时，即使字面相同也不能许诺场地设备",
  (kind) => {
    const pair = workshopOffer(kind);
    expect(judgePair(pair).card).toBeNull();
    expect(snapshotFor(pair)).toBeNull();
  },
);

it("场地供给与需要一致仍要有明确表述，不能只凭类别或项目名", () => {
  const pair = workshopOffer("equipment");
  expect(judgePair(pair).card?.kind).toBe("help");
  const passive = { ...fact("参加过工坊参观", "offer"), category: "equipment" as const };
  pair.candidate.profile!.rank = [passive];
  pair.candidate.profile!.cite = [passive];
  expect(judgePair(pair).card).toBeNull();
});

it("旧快填没有供给类别，仍按具体可引用经验判断", () => {
  expect(judgePair(workshopOffer()).card?.kind).toBe("help");
  expect(judgePair(workshopOffer(undefined, null)).card?.kind).toBe("help");
  expect(judgePair(workshopOffer("equipment", null)).card?.kind).toBe("help");
});

it("明确选择的需要类别也要匹配，不能因字面上的安排参观忽略冲突", () => {
  expect(judgePair(workshopOffer("equipment", "funding")).card).toBeNull();
});

it("同编号排序与引用用途矛盾时撤销旧卡，不向模型候选号放行", () => {
  const pair = workshopOffer("equipment");
  const prior = snapshotFor(pair);
  expect(prior).not.toBeNull();
  const changed = { ...pair.candidate.profile!.cite[0]!, category: "job" as const };
  pair.candidate.profile!.cite = [changed];
  pair.hints = { factIds: [changed.id] };
  expect(judgePair(pair).card).toBeNull();
  expect(recheckPair(pair, prior)).toBeNull();
});

it("只有能提供的事实可带供给类别，角色不对就不能替对方许诺", () => {
  const pair = workshopOffer("equipment");
  const invalid = { ...pair.candidate.profile!.rank[0]!, role: "evidence" as const };
  pair.candidate.profile!.rank = [invalid];
  pair.candidate.profile!.cite = [invalid];
  expect(judgePair(pair).card).toBeNull();
});

it("反向的私密需要遇到供给类别不合，不提高排序也不改变公开理由", () => {
  const pair = workshopOffer("equipment");
  const self = { ...fact("可共享天文观测样本", "offer"), category: "experience" as const };
  pair.viewer.profile!.rank = [self];
  pair.viewer.profile!.cite = [self];
  const plain = judgePair(pair);
  pair.candidate.needs = needs("需要天文观测样本", true, "data");
  const rejected = judgePair(pair);
  expect(rejected.priority).toBe(plain.priority);
  const valid = { ...self, category: "data" as const };
  pair.viewer.profile!.rank = [valid];
  pair.viewer.profile!.cite = [valid];
  const qualified = judgePair(pair);
  expect(qualified.priority).toBeGreaterThan(plain.priority);
  expect(JSON.stringify(qualified)).toEqual(JSON.stringify(plain));
  expect(JSON.stringify(qualified)).not.toMatch(/天文|样本|category|equipment|data/u);
});

it.each([
  ["skill", "校准声级计", "我可以校准声级计"],
  ["experience", "了解土壤修复经验", "做过土壤修复"],
  ["funding", "寻找创业资助", "愿意提供创业资助"],
  ["job", "寻找木工岗位", "有木工岗位开放招聘"],
  ["equipment", "借一台摄像机", "可出借摄像机"],
  ["network", "认识木雕师", "可以引荐木雕师"],
  ["data", "气候观测数据", "可共享气候观测数据"],
  ["time", "周五协助布置会场", "周五有空协助布置会场"],
] as const)("同为 %s，有具体内容就按原文解释，不展示内部分类字段", (category, request, text) => {
  const pair = workshopOffer();
  pair.viewer.needs = needs(request, false, category);
  const record = { ...fact(text, "offer"), category };
  pair.candidate.profile!.rank = [record];
  pair.candidate.profile!.cite = [record];
  const result = judgePair(pair);
  expect(result.card?.reason).toContain(text);
  expect(result.card?.kind).toBe("help");
  expect(JSON.stringify(result)).not.toContain("category");
});
