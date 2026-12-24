/**
 * 助手的能力目录（17 第 4 节）。一项能力是主办方能勾选的一件事，背后是一到几个 AI 工具。
 * 工具由各服务实现；这里只说明它们怎么组合、给谁用。
 *
 * 归进能力的工具只能经助手服务调用。没有归进来的（画像访谈、办活动、通用选项卡）照旧。
 */
import { toMcpToolName, type ToolDefinition } from "./mcp/define";
import { ALL_TOOLS } from "./mcp";

export interface Capability {
  name: string;
  /** 主办方勾选时看到的名字和说明 */
  label: string;
  description: string;
  /** member 参与者的助手可用；organizer 只给主办方的助手 */
  audience: "member" | "organizer";
  /** read 只查询；draft 起草，本人在界面上确认后才生效 */
  effect: "read" | "draft";
  /** 契约里的工具名，例如 match.find */
  tools: readonly string[];
}

export const CAPABILITIES: readonly Capability[] = [
  {
    name: "event.info",
    label: "活动信息",
    description: "回答活动时间、地点、简介和报名人数",
    audience: "member",
    effect: "read",
    tools: ["match.event_info"],
  },
  {
    name: "people.find",
    label: "找人推荐",
    description: "按此刻的需要推荐本场的人，浏览、比较和换一批",
    audience: "member",
    effect: "read",
    tools: [
      "match.find",
      "match.browse",
      "match.compare",
      "match.feedback",
      "ui.show_people",
      "ui.compare_people",
      "ui.show_need",
      "ui.show_shortlist",
    ],
  },
  {
    name: "people.view",
    label: "看某人详情",
    description: "打开某个人的详情和画像，回答关于 TA 的追问",
    audience: "member",
    effect: "read",
    tools: ["match.get_person", "match.ask_about", "ui.open_person"],
  },
  {
    name: "people.introduce",
    label: "起草介绍",
    description: "替本人写一段开场介绍；发送仍由本人点击",
    audience: "member",
    effect: "draft",
    tools: ["match.introduce"],
  },
];

/** 每个助手都有的工具：只在对话里出一道选择题，不读任何数据 */
export const ASSISTANT_BASE_TOOLS: readonly string[] = ["ui.ask_choice"];

/** 这个工具归哪项能力；不归助手管的返回 undefined */
export function capabilityOfTool(
  name: string,
  registry: readonly Capability[] = CAPABILITIES,
): Capability | undefined {
  return registry.find((capability) => capability.tools.includes(name));
}

const BY_MCP_NAME = new Map<string, ToolDefinition>(
  ALL_TOOLS.map((tool) => [`${tool.namespace}/${toMcpToolName(tool.name)}`, tool]),
);

/** MCP 里的 match_find 换回契约名 match.find */
export function contractToolName(namespace: string, mcpName: string): string | undefined {
  return BY_MCP_NAME.get(`${namespace}/${mcpName}`)?.name;
}
