import { contractToolName } from "@jiaoji/schema";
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
        "按这次需要找人，由服务端直接展示简卡。找到人后根据 conclusion 说出具体原因，不再调用其他工具或给选择题。只在需要澄清时问一句，不猜报名人数。",
    };
  if (name === "ui.show_skills")
    return {
      ...definition,
      description:
        "分析能力用 person，和我对照用 pair，全场用 event。个人和对照只选本段对话已展示的 person_id 或简卡 position。只根据本轮 conclusion 的计数和原话回答，不再调用其他工具。",
    };
  return definition;
}

const status: Record<string, [string, string]> = {
  "match.event_info": ["正在查活动信息", "查了活动信息"],
  "activity.schedule": ["正在查日程", "查了日程"],
  "activity.teams": ["正在看队伍", "看了队伍和招募"],
  "activity.projects": ["正在看项目", "看了本场项目"],
  "activity.contest": ["正在查比赛安排", "查了比赛安排"],
  "activity.games": ["正在看打卡和抽奖", "看了打卡和抽奖"],
  "activity.mine": ["正在查你的进度", "查了你的进度"],
  "activity.person": ["正在查本场经历", "查了本场经历"],
  "activity.organizer": ["正在查主办方信息", "查了主办方信息"],
  "match.find": ["正在找人", "查了本场人选"],
  "match.browse": ["正在查看成员", "看了本场成员"],
  "match.get_person": ["正在看资料", "看了TA的资料"],
  "match.ask_about": ["正在核对原话", "核对了原话"],
  "match.compare": ["正在对照资料", "对照了几位的资料"],
  "match.feedback": ["正在记录反馈", "记下了你的反馈"],
  "match.introduce": ["正在准备申请窗", "准备好了申请窗"],
  "ui.show_skills": ["正在核对原话", "核对了原话和计数"],
};

export function toolSummary(name: string, ok?: boolean) {
  if (ok === false) return "这次没能完成，请稍后重试";
  const label = status[name];
  return ok ? (label?.[1] ?? "已处理") : (label?.[0] ?? "正在处理");
}
