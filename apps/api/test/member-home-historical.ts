import type { EventTemplateId, PhaseGuide } from "@jiaoji/schema";
import { scene } from "./member-home-samples";

// 已开打卡和抽奖的旧场保存过这三段引导，不能跟着新建模板变。
const savedGuides: Record<string, PhaseGuide> = {
  group: {
    headline: "和搭档一起完成打卡",
    steps: [
      { label: "查看本场任务", target: "tasks" },
      { label: "和搭档一起挑战", target: "tasks" },
      { label: "按任务要求确认打卡", target: "tasks" },
    ],
    button: { label: "去打卡", target: "tasks" },
    focus: ["tasks"],
    via: "talk",
  },
  free: {
    headline: "看看大家的分享，查看抽奖资格",
    steps: [
      { label: "核对打卡记录", target: "tasks" },
      { label: "看看大家分享的现场照片", target: "plaza" },
      { label: "查看抽奖资格和结果", target: "lottery" },
    ],
    button: { label: "看抽奖资格", target: "lottery" },
    focus: ["lottery"],
    via: "discover",
  },
  after: {
    headline: "去相册回看大家的精彩瞬间",
    steps: [
      { label: "查看抽奖结果", target: "lottery" },
      { label: "浏览活动相册", target: "album" },
      { label: "打开喜欢的照片，给原帖点赞", target: "album" },
    ],
    button: { label: "打开相册", target: "album" },
    focus: ["plaza"],
    via: "discover",
  },
};

export function historicalScene(template: EventTemplateId) {
  const fixture = scene(template);
  if (template === "casual") {
    for (const phase of fixture.event.phases) {
      const saved = savedGuides[phase.id];
      if (saved) phase.guide = structuredClone(saved);
    }
  }
  return fixture;
}
