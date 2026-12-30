import {
  activityMap,
  templateMap,
  missingForPublish,
  type ActivityKind,
  type ActivityPresetStatus,
  type EventTemplateId,
  type OwnedEvent,
} from "@jiaoji/schema";
import type { RosterState } from "../roster-data";
import { rosterProblem } from "../enrollment-rules";

export type Setup = ActivityPresetStatus & {
  template_id: EventTemplateId;
  state: "pending" | "ready";
};
export const templateNames = templateMap((item) => item.name);
export const setupHints = templateMap((item) => item.hint);
const labels = activityMap(({ home, label }) => home.panelTitle ?? label);

export function activityList(setup: Setup, event: OwnedEvent) {
  const kinds = Object.keys(labels) as ActivityKind[];
  const items = kinds.map((kind) => {
    const matching = setup.activities.filter((item) => item.kind === kind);
    const opened = matching.filter((item) => item.open);
    const destination = opened[0] ?? matching[0];
    const link = destination ? "#event-activity-" + destination.id : "#event-activities";
    const label = labels[kind] + (opened.length > 1 ? " × " + opened.length : "");
    return { label, link, active: opened.length > 0 };
  });
  return [
    ...items,
    { label: "广场", link: "#event-content", active: event.settings.plaza.enabled },
  ];
}

export type Stage = "草稿" | "未开始" | "进行中" | "已结束";
export function eventStage(event: OwnedEvent, now: number): Stage {
  if (event.status === "draft") return "草稿";
  if (event.info.ends_at && Date.parse(event.info.ends_at) <= now) return "已结束";
  if (event.info.untimed) return "进行中";
  return event.info.starts_at && Date.parse(event.info.starts_at) <= now ? "进行中" : "未开始";
}

export function publishIssues(
  event: OwnedEvent,
  setup: Setup | undefined,
  roster: Pick<RosterState, "overview" | "busy" | "error">,
) {
  const problems: { message: string; href: string }[] = [];
  const missing = missingForPublish(event.info);
  if (missing.length)
    problems.push({ message: "请填写" + missing.join("、"), href: "#event-edit" });
  if (event.join_policy === "roster") {
    const message = rosterProblem({ event, roster }, true);
    if (message) problems.push({ message, href: "#event-roster" });
  }
  if (setup?.state === "pending")
    problems.push({ message: "请创建者接着完成原草稿配置", href: "#event-setup" });
  for (const issue of setup?.issues ?? []) {
    problems.push({ message: issue.message, href: "#event-activity-" + issue.activity_id });
  }
  return problems;
}

export function afterPublish(event: OwnedEvent, stage: Stage, setup?: Setup) {
  if (stage === "已结束")
    return {
      title: "查看活动复盘",
      href: "#event-report",
      hint: "本场已结束，不再接受报名或新的好友申请。请在明细保留期内导出需要的记录。",
    };
  if (event.pending_count)
    return {
      title: "处理 " + event.pending_count + " 份申请",
      href: "#event-members",
      hint: "先核对报名答案。通过后，参加者才能进入本场活动。",
    };
  if (setup?.issues.length)
    return { title: "补齐现场设置", href: "#event-activities", hint: setup.issues[0].message };
  if (stage === "进行中")
    return {
      title: "管理当前时段",
      href: "#event-timeline",
      hint: "按现场进度切换阶段，或交给活动时间自动切换。",
    };
  if (event.registration_paused)
    return {
      title: "检查报名设置",
      href: "#event-registration",
      hint: "普通报名已暂停。核对名单入场规则后再分享邀请。",
    };
  return {
    title: "邀请参加者",
    href: "#event-invite",
    hint: "下载带二维码的海报，或复制本场邀请链接。",
  };
}
