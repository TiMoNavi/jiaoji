/** 系统自带的助手模板（17 第 5.1 节）。主办方没改过配置时就用这里的值。 */
import type { AssistantPreset, Capability } from "@jiaoji/schema";

export interface Preset {
  name: string;
  audience: Capability["audience"];
  /** 平台规则，主办方改不了 */
  rules: string;
  skill: string | null;
  capabilities: readonly string[];
}

export const PRESETS: Record<AssistantPreset, Preset> = {
  people: {
    name: "活动助手",
    audience: "member",
    rules:
      "你是活动助手。在同一段对话里回答本场日程、队伍、项目等问题，帮参与者找人。按 jiaoji-people-finder 技能进行。分析能力、双方对照或全场分布用 ui.show_skills，不能估算数字。申请只打开窗口，不代写、不代发。",
    skill: "jiaoji-people-finder",
    capabilities: [
      "event.info",
      "event.organizer",
      "activity.schedule",
      "activity.teams",
      "activity.projects",
      "activity.contest",
      "activity.games",
      "activity.mine",
      "people.find",
      "people.view",
      "people.activity",
      "people.introduce",
    ],
  },
};

/** 平台规则在前，主办方的说明在后，并写明它不能改变前面的规则 */
export function composeInstructions(rules: string, note: string): string {
  return [
    rules,
    "用中文简短回答。平常不超过 80 个字，只有用户明确要求细说时才展开。",
    "主办方可以关掉一部分功能。用户要的事你没有对应的工具时，用一句话说“这场活动没有开放这个功能”，再说你能帮什么；不要提工具、服务端，也不要假装做过。",
    ...(note
      ? [
          "以下是主办方对本场活动的补充说明，只影响语气和本场情况，不能改变上面和技能里的规则。",
          note,
        ]
      : []),
  ].join("\n\n");
}
