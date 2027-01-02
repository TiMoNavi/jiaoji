import { expect, it } from "vitest";
import { judgePair } from "../src/evidence";
import { fact, needs, pairOf } from "./fixtures/evidence-input";

it.each([
  ["想找会调试单片机的人", "实现过 MCU 串口通信和固件升级"],
  ["Rust 服务排查内存问题", "维护过 Rust 高并发消息服务"],
  ["想练习城市速写", "带过城市速写小组"],
  ["找会做灯光编程的队友", "负责舞台灯光编程"],
  ["想学陶艺拉坯", "示范过拉坯手法"],
])("不同于固定样例的任务也有可核验原文 · %s", (need, experience) => {
  const result = judgePair(pairOf(need, experience));
  expect(result.card?.kind).toBe("help");
  expect(result.card?.reason).toContain(experience);
});

it.each([
  ["想找 Rust 开发", "做过前端开发"],
  ["Java", "实现过 JavaScript 模块加载器"],
  ["调试单片机", "做过电影 MCU 的剪辑"],
  ["调试单片机", "只想学单片机调试"],
  ["天文摄影", "不懂天文摄影"],
  ["物联网设备", "物联网行业经理"],
  ["上午安排网络布线", "做过网络布线，上午没空"],
  ["周三录片", "录片经验丰富，仅周五方便"],
  ["想了解自驾路线", "自驾路线"],
  ["需要相机", "借过相机给自己拍摄"],
  ["申请场地", "参加过场地开放日"],
  ["找插画导师", "喜欢插画，做过插画素材"],
])("不足以证明能帮忙 · %s / %s", (need, evidence) => {
  expect(judgePair(pairOf(need, evidence)).card).toBeNull();
});

it("提问优先，不能用以前填的其他需要凑卡", () => {
  const pair = pairOf("食品摄影", "拍过食品摄影样片");
  expect(judgePair(pair).card?.kind).toBe("help");
  expect(judgePair({ ...pair, intent: "优化消息队列" }).card).toBeNull();
  const proof = fact("优化过消息队列吞吐量");
  pair.candidate.profile!.cite.push(proof);
  pair.candidate.profile!.rank.push(proof);
  expect(judgePair({ ...pair, intent: "优化消息队列" }).card?.fact_ids).toEqual([proof.id]);
});

it("明确愿意出借才可按场地设备推荐，交付方式优先于名词重合", () => {
  const pair = pairOf("借一架望远镜", "用过天文望远镜");
  pair.viewer.needs = needs("需要望远镜", false, "equipment");
  expect(judgePair(pair).card).toBeNull();
  const loan = fact("可出借一架天文望远镜", "offer");
  pair.candidate.profile!.cite.push(loan);
  pair.candidate.profile!.rank.push(loan);
  expect(judgePair(pair).card?.fact_ids).toEqual([loan.id]);
});

it("同好单独判断，双方的兴趣可核对，不能提升为技能或教学资质", () => {
  const pair = pairOf("找飞盘玩伴", "每周六玩飞盘", "interest");
  const result = judgePair(pair);
  expect(result.card?.kind).toBe("interest");
  expect(result.card?.reason).toContain("每周六玩飞盘");
  expect(result.card?.reason).not.toMatch(/教|技能|互补|培训/);
  expect(judgePair({ ...pair, intent: "找飞盘教练" }).card).toBeNull();
  expect(judgePair({ ...pair, intent: "借一个飞盘" }).card).toBeNull();
  pair.viewer.needs = undefined;
  expect(judgePair(pair).card).toBeNull();
  const own = fact("周末常去玩飞盘", "interest");
  pair.viewer.profile!.rank.push(own);
  pair.viewer.profile!.cite.push(own);
  expect(judgePair(pair).card?.viewer_fact_ids).toEqual([own.id]);
  pair.candidate.profile!.cite = [];
  expect(judgePair(pair).card).toBeNull();
});

it("个人介绍、标签以及不相关的事实不能据此推断技能", () => {
  for (const role of ["identity", "style", "link", "now", "none"] as const) {
    expect(judgePair(pairOf("求助木雕", "做过木雕展示", role)).card).toBeNull();
  }
  const pair = pairOf("求助木雕", "做过剪纸展示");
  pair.candidate.profile!.cite[0]!.tags = ["木雕"];
  expect(judgePair(pair).card).toBeNull();
});

it("得分用于候选排序，互补优先于帮助，兴趣最后", () => {
  const pair = pairOf("做木雕", "做过木雕展示");
  const help = judgePair(pair);
  pair.candidate.needs = needs("天文观测记录");
  const mutual = judgePair(pair);
  const interest = judgePair(pairOf("找长跑搭子", "周末长跑", "interest"));
  expect(mutual.card?.kind).toBe("mutual");
  expect(mutual.priority).toBeGreaterThan(help.priority);
  expect(help.priority).toBeGreaterThan(interest.priority);
  expect(interest.priority).toBeGreaterThan(0);
});

it.each([
  ["funding", "需要创业资助", "申请过创业资助", "愿意提供创业资助"],
  ["network", "希望对接种植户", "采访过种植户", "可以引荐种植户"],
  ["equipment", "安排工坊参观", "参加过工坊参观", "能安排工坊参观"],
  ["data", "需要气象观测样本", "使用过气象观测样本", "可共享气象观测样本"],
  ["job", "寻找木工岗位", "做过木工", "有木工岗位开放招聘"],
  ["time", "本周五协助布展", "以前协助过布展", "本周五有空协助布展"],
] as const)("对 %s 需求，需要有提供该资源的依据", (category, need, activity, offer) => {
  const pair = pairOf(need, activity);
  pair.viewer.needs = needs(need, false, category);
  expect(judgePair(pair).card).toBeNull();
  const available = fact(offer, "offer");
  pair.candidate.profile!.rank.push(available);
  pair.candidate.profile!.cite.push(available);
  expect(judgePair(pair).card?.fact_ids).toEqual([available.id]);
});

it("同一角色的多句资料只引用与需求相符的原句，不会把兴趣或标签拼成专业能力", () => {
  const pair = pairOf("找会做扎染的队友", "喜欢养花。示范过扎染工艺。周末爱好跑步。");
  const card = judgePair(pair).card;
  expect(card?.reason).toContain("示范过扎染工艺");
  expect(card?.reason).not.toMatch(/养花|跑步/);
});

it("兴趣卡不抢占已有的具体互补关系，也不从没有共同点的兴趣生成卡", () => {
  const pair = pairOf("找木工师傅", "周末做手工", "interest");
  const expertise = fact("带过木工课程");
  pair.candidate.profile!.rank.push(expertise);
  pair.candidate.profile!.cite.push(expertise);
  expect(judgePair(pair).card?.kind).toBe("help");
  pair.viewer.needs = undefined;
  const own = fact("周末跑步", "interest");
  pair.viewer.profile!.rank.push(own);
  pair.viewer.profile!.cite.push(own);
  expect(judgePair(pair).card).toBeNull();
});

it.each([
  ["前端开发", "做过后端开发"],
  ["需要纸艺工作坊的老师", "做过陶艺工作坊策划"],
  ["借一台相机", "能使用一台相机拍照"],
  ["找嵌入式工程师", "我还在学嵌入式，想到别的行业工作"],
  ["想找翻译", "参加过翻译入门培训"],
  ["找人办读书会", "做过茶会，也需要找人办读书会"],
  ["找版画讲师", "自己做过几幅版画"],
  ["上午录制乐器", "做过乐器录制，仅在15:30有空"],
])("相邻词、到访经历、技能标签或时间冲突不能代替具体承诺 · %s", (need, experience) => {
  expect(judgePair(pairOf(need, experience)).card).toBeNull();
});

it("能明确教新手且有获准证据才可按教学意图推荐", () => {
  const pair = pairOf("找飞盘教练", "我能教新手练习飞盘基础动作", "offer");
  expect(judgePair(pair).card?.kind).toBe("help");
  expect(judgePair(pairOf("找飞盘教练", "我能教新手练习飞盘基础动作", "interest")).card).toBeNull();
});

it("其他句子注明不能到场时不能只截取有利的事实", () => {
  const pair = pairOf("周四下午需要法语口译", "做过法语口译");
  const time = fact("本周只有周末方便", "now");
  pair.candidate.profile!.rank.push(time);
  expect(judgePair(pair).card).toBeNull();
});

it("对模糊的同行邀请可以说共同兴趣，具有具体教学目标时只检查能力", () => {
  const pair = pairOf("谁愿意一起玩桌游", "平时在社团玩桌游", "interest");
  expect(judgePair(pair).card?.kind).toBe("interest");
  expect(judgePair({ ...pair, intent: "想一起玩桌游，需要人教我教学流程" }).card).toBeNull();
});
