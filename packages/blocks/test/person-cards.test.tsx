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
  expect(card).toContain('data-density="rich"');
  expect(card).toContain('src="/avatars/default-rect.png"');
  expect(card).not.toContain("data-placeholder");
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
  expect(html).toContain('src="/avatars/default-rect.png"');
  expect(html).toContain('class="slip-tags"');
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

it("没有短句时用已经核对过的第一分句，卡片不因超过旧字数上限只剩标题", () => {
  const detail =
    "我在转角处调试定位连续性并排查过两层楼相邻通道的蓝牙信号互相干扰和路口指示延迟问题";
  const html = sheet({
    ...basics,
    timeline: [{ title: "室内导航", detail }],
    work: ["室内导航：别的文字"],
  });
  expect(html).toContain(detail);
  expect(html).not.toContain("别的文字");
});

it("五百字无标点旧经历完整保留在时间线内，末尾的否定不能删去", () => {
  const detail = "试走路口".repeat(124) + "尚未通过";
  const html = sheet({ ...basics, timeline: [{ title: "路线核验", detail }] });
  expect(html).toContain('<p class="role">' + detail + "</p>");
  expect(html).toContain("为什么是 TA");
});

it("有短句时沿用核对后的内容，不出现字段名或原文的第二句", () => {
  const html = sheet({
    ...basics,
    timeline: [{ title: "我负责的部分", detail: "在拐角校准定位" }],
    work: ["原文的第二句"],
    offers: ["测试装置"],
  });
  expect(html).toContain('data-density="mid"');
  expect(html.match(/在拐角校准定位/g)).toHaveLength(1);
  expect(html).not.toMatch(/我负责的部分|原文的第二句/);
  const old = sheet({ ...basics, work: ["我负责的部分", "排查地图偏移"] });
  expect(old).toContain("排查地图偏移");
  expect(old).not.toContain("我负责的部分");
});

it("只有兴趣或一个名字使用最大头像档，简卡没有操作或理由", () => {
  const minimal = { tagline: "", identity: [], work: [], needs: [], offers: [] };
  for (const card of [minimal, { ...minimal, interests: [{ title: "手绘" }] }]) {
    const html = sheet(card);
    expect(html).toContain('data-density="few"');
    expect(html).toContain("乔木");
    expect(html).not.toMatch(/我擅长|我能帮你|做过的事/);
  }
});

it("本人照片优先于卡通图，不为头像附带 SVG 垫图", () => {
  const portrait = "/api/avatars/paper?v=1";
  const html = renderToStaticMarkup(
    <>
      <PersonSheet name="苏遥" avatar={portrait} />
      <PersonSlip name="苏遥" avatar={portrait} />
    </>,
  );
  expect(html).toContain(portrait);
  expect(html).not.toMatch(/data-placeholder|default-rect|default-circle/);
});
