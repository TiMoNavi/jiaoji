import { expect, it } from "vitest";
import { judgePair, recheckPair, snapshotFor, type PairInput } from "../src/evidence";
import { fact, needs, pairInput, pairOf } from "./fixtures/evidence-input";
import { mutualPairs } from "./fixtures/mutual-pairs";

function reason(pair: PairInput) {
  const { card } = judgePair(pair);
  expect(card).not.toBeNull();
  expect(card!.reason.length).toBeLessThanOrEqual(30);
  expect(card!.reason).not.toMatch(/\.\.\.|…|对方写道|就这件事/u);
  expect(recheckPair(pair, snapshotFor(pair))).toEqual(card);
  return card!.reason;
}

it.each(mutualPairs.filter((sample) => sample.proof))(
  "第 $number 对交换观看方向仍是整句短理由",
  (sample) => {
    const pair = pairInput(sample);
    expect(reason(pair)).toContain(sample.proof!.candidate);
    if (sample.expected === "mutual") {
      expect(reason(pair)).toContain(sample.proof!.viewer);
      const reverse = { ...pair, viewer: pair.candidate, candidate: pair.viewer };
      expect(reason(reverse)).toContain(sample.proof!.viewer);
    }
  },
);

it("从多个需要中只选当前匹配成功的可见一条，撤回授权后旧卡不能继续交付", () => {
  const pair = pairOf("想找水彩同好", "修复过走廊导航的定位偏差");
  const request = needs("想排查定位偏差").rank[0]!;
  const items = [...pair.viewer.needs!.rank, request];
  pair.viewer.needs = { rank: items, cite: items, hasPrivate: false };
  expect(reason(pair)).toBe("你想排查定位偏差，TA修复过走廊导航的定位偏差");
  const prior = snapshotFor(pair);
  pair.viewer.needs = { rank: items, cite: [items[0]!], hasPrivate: true };
  expect(recheckPair(pair, prior)).toBeNull();
  expect(reason(pair)).not.toMatch(/排查|水彩/u);
});

it("私人需要、用途不一致、重复编号和过期版本只用于排序，不改写为可见目标", () => {
  const pair = pairOf("想偷练陶艺拉坯", "示范过陶艺拉坯");
  const { rank } = pair.viewer.needs!;
  const item = rank[0]!;
  for (const cite of [[], [{ ...item, version: 2 }], [{ ...item, text: "做陶艺" }], [item, item]]) {
    pair.viewer.needs = { rank, cite, hasPrivate: false };
    expect(reason(pair)).not.toMatch(/偷练|私密|反向|也需要/u);
  }
});

it.each(["team", "dialogue"] as const)("不复述搜索原话或队伍缺口，仍有具体经历 · %s", (surface) => {
  const pair = pairOf("另外一个方向", "调试过蓝牙信标");
  const line = reason({ ...pair, surface, intent: "保密原型要调试蓝牙信标" });
  expect(line).toContain("调试过蓝牙信标");
  expect(line).not.toMatch(/另外一个|保密|原型/u);
  if (surface === "team") expect(line).toContain("队里");
});

it.each([
  "从未负责过动画渲染",
  "没有做过动画渲染",
  "我不负责动画渲染",
  "团队做过动画渲染，我负责现场调度",
  "我负责现场调度，动画渲染由同事完成",
  "我负责动画渲染吗？",
])("不能把否定、疑问或别人的分工说成本人会做 · %s", (text) => {
  expect(judgePair(pairOf("想找动画渲染", text)).card).toBeNull();
});

it("混合署名仅引用本人明确负责的部分，不抹掉限制", () => {
  const pair = pairOf("找现场调度", "团队做过动画渲染，我只负责现场调度");
  const text = reason(pair);
  expect(text).toContain("只负责现场调度");
  expect(text).not.toContain("动画渲染");
});

it.each([
  "同事负责交通，我可以提供拍摄设备，但不外借",
  "同事负责交通，我可以提供拍摄设备，仅限本组",
  "我可以提供拍摄设备，但不外借，同事负责交通",
  "我可以提供拍摄设备，仅限本组，同事负责交通",
  "同事负责交通，如果场馆批准，我可以提供拍摄设备",
  "同事负责交通，我可以提供拍摄设备，具体范围还在协商",
  "同事负责交通，我可以提供拍摄设备。具体范围还在协商。",
  "同事负责交通；我可以提供拍摄设备；借用条件另谈。",
  "具体范围还在协商，我可以提供拍摄设备，同事负责交通",
  "同事负责交通，我可以提供拍摄设备，我还在确认交接方式",
  "同事负责交通，我可以提供拍摄设备。我只借给本组。",
  "同事负责交通，我可以提供拍摄设备；但不外借。",
  "仅限本组，我可以提供拍摄设备",
  "我可以提供拍摄设备，但不外借",
  "我可以提供拍摄设备。仅限本组。",
  "同事可以提供拍摄设备，我负责交通",
  "我的同事可以提供拍摄设备",
  "我负责交通，同事可以提供拍摄设备",
])("不拆开条件或把别人的设备说成自己能借 · %s", (offer) => {
  expect(judgePair(pairOf("想借拍摄设备", offer, "offer")).card).toBeNull();
});

it.each([
  "同事负责交通，我可以提供拍摄设备",
  "我可以提供拍摄设备，同事负责交通",
  "我可以提供拍摄设备。同事负责交通。",
  "我可以提供拍摄设备",
])("明确的本人供给在前在后都可单独核对 · %s", (offer) => {
  const text = reason(pairOf("想借拍摄设备", offer, "offer"));
  expect(text).toContain("我可以提供拍摄设备");
  expect(text).not.toContain("交通");
});

it("共同兴趣指向双方写过的事，不扩写为教学、组队或帮助承诺", () => {
  const pair = pairOf("找观鸟同好", "喜欢观鸟", "interest");
  expect(reason(pair)).toBe("你想找观鸟同好，TA喜欢观鸟");
  const own = fact("我喜欢观鸟", "interest");
  pair.viewer.needs = undefined;
  pair.viewer.profile!.rank = [own];
  pair.viewer.profile!.cite = [own];
  expect(reason(pair)).toBe("你们都对「观鸟」感兴趣");
  expect(judgePair({ ...pair, intent: "想找观鸟教练" }).card).toBeNull();
});

it("超过画布空间时整句略去，不能拆掉原本的条件，也不露出排序专用事实", () => {
  const pair = pairOf("想先学手绘地图", "制作过手绘地图，" + "细节要看现场安排和工具".repeat(11));
  pair.candidate.profile!.rank.unshift(fact("开发过手绘地图内部课程"));
  expect(reason(pair)).not.toMatch(/细节要|内部课程|制作过/u);
});
