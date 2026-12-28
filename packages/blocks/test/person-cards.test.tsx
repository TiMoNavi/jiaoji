import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { MatchPersonCard } from "@jiaoji/schema";
import { PersonSheet, PersonSlip } from "../src/person-cards/cards";
import { sentence } from "../src/person-cards/content";

const basics: MatchPersonCard = {
  tagline: "把定位误差查到一个转角",
  identity: ["工程师", "杭州"],
  tags: ["蓝牙", "地图", "现场测试"],
  work: [],
  offers: [],
  needs: [],
};

function sheet(card: MatchPersonCard) {
  return renderToStaticMarkup(<PersonSheet name="乔木" card={card} reason="你们都在研究定位" />);
}

it("复用说明书的封面、个人介绍、词块和时间线，不重复展示同一个专长", () => {
  const card = sheet({
    ...basics,
    strengths: ["室内定位", "蓝牙测距", "轨迹校准", "现场测试", "看日志"],
    offers: ["室内定位"],
    timeline: [{ title: "拐角导航", period: "2025.9 至今", detail: "参与校准" }],
  });
  for (const text of [
    'class="cover"',
    'class="bio-facts"',
    "default-avatar portrait",
    "word-cloud",
    "timeline-node",
    "拐角导航",
    "参与校准",
    "为什么是 TA",
  ]) {
    expect(card).toContain(text);
  }
  expect(card.match(/室内定位/g)).toHaveLength(1);
  expect(card).not.toMatch(/一些数字|这场想找|我能帮你/);
});

it("数字保留口径，文字和兴趣不需要编造经历就可排版", () => {
  const numbers = sheet({
    ...basics,
    stats: [{ value: "62 kg", label: "最近一次承重", basis: "现场测量" }],
  });
  expect(numbers).toContain("62 kg");
  expect(numbers).toContain("现场测量");
  for (const words of [["河岸"], ["散步", "手绘地图"], ["沿河散步", "手绘地图", "慢慢走"]]) {
    const interests = sheet({ ...basics, interests: words.map((title) => ({ title })) });
    expect(interests).toContain("我喜欢");
    for (const text of words) expect(interests).toContain(text);
    expect(interests).not.toMatch(/做过的事|一些数字|我擅长/);
  }
});

it("单句、标签和数字不从中间裁掉，联系方式所在的整段不参与摘取", () => {
  const tail = "不能切断".repeat(25);
  expect(sentence("这是完整的一句。" + tail, 18)).toBe("这是完整的一句。");
  expect(sentence(tail, 18)).toBe("");
  expect(sentence("本来会出现。邮箱 mail@example.test", 12)).toBe("");
  const card = sheet({
    ...basics,
    work: [tail],
    offers: [tail],
    needs: [tail],
    stats: [{ value: "62 kg", label: "总计", basis: tail }],
  });
  expect(card).not.toMatch(/不能切断|62 kg|一些数字|我能帮你|这场想找|做过的事/);
});

it("同页多张卡片与完整说明书使用不同的栏目锚点和 SVG 资源", () => {
  const html = renderToStaticMarkup(
    <>
      <PersonSheet name="甲" card={basics} />
      <PersonSheet name="乙" card={basics} />
    </>,
  );
  const anchors = [...html.matchAll(/ id="([^"]+)"/gu)].map((match) => match[1]);
  expect(anchors.length).toBeGreaterThan(4);
  expect(anchors).not.toContain("about");
  expect(new Set(anchors).size).toBe(anchors.length);
});

it("简卡只取姓名、原话和最多三个不同标签，拒绝社交账号", () => {
  const html = renderToStaticMarkup(
    <PersonSlip
      name="乔木"
      tagline={basics.tagline}
      tags={["蓝牙", "地图", "蓝牙", "微信号：demo", "绘图", "第四个"]}
    />,
  );
  expect(html).toContain(basics.tagline);
  expect(html).toContain("绘图");
  expect(html.match(/蓝牙/g)).toHaveLength(1);
  expect(html).not.toMatch(/微信|第四个|为什么|我想认识|<button/);
});

it("换行不算句末，引号里没有说完的句子不取，成对的引号一起保留", () => {
  const continuation =
    "定位模块调整到稳定状态并完成后面楼层切换功能的现场测绘伙伴接着一起开发小程序。";
  expect(sentence("我这次想找一位能帮我把\n" + continuation, 42)).toBe("");
  expect(sentence("“明天见。”" + continuation, 12)).toBe("“明天见。”");
  expect(sentence("“明天见。" + continuation + "”", 12)).toBe("");
  expect(sentence("想沿着河岸\n散一散步。" + continuation, 14)).toBe("想沿着河岸\n散一散步。");
});

it("兴趣不满三项时仍展示完整长标题和可放下的说明", () => {
  const card = sheet({
    ...basics,
    interests: [{ title: "摄影", detail: "喜欢收集老桥的石刻" }, { title: "沿老旧铁路徒步旅行" }],
  });
  expect(card).toContain("喜欢收集老桥的石刻");
  expect(card).toContain("沿老旧铁路徒步旅行");
  expect(card.match(/我喜欢/g)).toHaveLength(1);
});
