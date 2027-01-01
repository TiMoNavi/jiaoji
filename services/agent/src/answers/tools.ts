import { capabilityOfTool, contractToolName } from "@jiaoji/schema";
import type { AgentTool } from "@jiaoji/server";
import { permitted, type Evidence } from "./evidence";

export function forModel(value: unknown, conclusion?: Evidence) {
  if (!conclusion || !value || typeof value !== "object") return value;
  if (conclusion.kind !== "people") return { delivered: true, conclusion };
  // 简卡上的头像、账号、推荐号和问候语都不是本轮结论的依据。
  const { run_id, summary, solved, matchable_profile_count } = value as Record<string, unknown>;
  return {
    run_id,
    status: "ok",
    summary: typeof summary === "string" ? permitted(summary) : undefined,
    solved: typeof solved === "boolean" ? solved : undefined,
    matchable_profile_count: Number.isSafeInteger(matchable_profile_count)
      ? matchable_profile_count
      : undefined,
    conclusion,
  };
}

export function toolDescription({ namespace, definition }: AgentTool) {
  const name = contractToolName(namespace, definition.name);
  if (name === "match.find")
    return {
      ...definition,
      description:
        "按这次需要找人，简卡由服务端直接放到用户眼前。回来后根据 conclusion 里的 why、quote 和 note，用自己的话讲讲为什么值得聊。找到人后直接讲，不用再给选项。需求不清楚时会返回一个问题。",
    };
  if (name === "ui.show_skills")
    return {
      ...definition,
      description:
        "看一个人用 person，和我对照用 pair，全场用 event。个人和对照只选本段对话已展示的 person_id 或简卡 position。图由服务端展示，你根据 conclusion 说说图上看不出来的意思，数字照它给的用。",
    };
  if (name === "ui.ask_choice")
    return {
      ...definition,
      description: "他完全没方向时，用几个选项帮他想。已经找到人或能直接回答时不要用。",
    };
  return definition;
}

export function toolSummary(name: string, ok?: boolean) {
  if (ok === false) return "这次没能完成，请稍后重试";
  const label = capabilityOfTool(name)?.label;
  if (!label) return ok ? "已处理" : "正在处理";
  if (/^(?:搜索|查看|看|打开|记录|比较)/u.test(label)) return (ok ? "已" : "正在") + label;
  return (ok ? "查了" : "正在查") + label;
}
