import {
  ACTIVITY_BLOCKS,
  phaseAttributes,
  waitlistEnabled,
  type PhaseSchedule,
  type ActivityList,
  blockDefinition,
  templateMap,
  missingForPublish,
  type ActivityPresetStatus,
  type BlockDescription,
  type EventTemplateId,
  type OwnedEvent,
} from "@jiaoji/schema";
import { captions } from "./timeline-options";
import { entryConfigured, gridChoices } from "./entries-model";
import type { RosterState } from "../roster-data";
import { rosterProblem } from "../enrollment-rules";
import { capacityHint, invitationStatus } from "../invitation-state";

export type Setup = ActivityPresetStatus & {
  template_id: EventTemplateId;
  state: "pending" | "ready";
};
export const templateNames = templateMap((item) => item.name);
export const setupHints = templateMap((item) => item.hint);
const hasMemberPage = (block: BlockDescription) => block.pages.includes("member");
const memberActivities = ACTIVITY_BLOCKS.filter(hasMemberPage);

export function activityList(setup: Setup, event: OwnedEvent) {
  const items = memberActivities.map(({ kind, home, label }) => {
    const matching = setup.activities.filter((item) => item.kind === kind);
    const opened = matching.filter((item) => item.open && entryConfigured(item, setup.issues));
    const destination = opened[0] ?? matching.find((item) => item.open) ?? matching[0];
    const link = destination ? "#event-activity-" + destination.id : "#event-activities";
    return { label: home.panelTitle ?? label, link, count: opened.length };
  });
  const widgets = gridChoices(event.settings, [])
    .filter((item) => hasMemberPage(blockDefinition(item.kind)))
    .map((item) => ({
      label: item.title,
      link: "#event-entries",
      count: Number(item.open),
    }));
  // 这里只给出入口提示。重名项使用一个链接，排序编辑仍按原实例分别保存。
  const groups = new Map<string, { count: number; link: string }>();
  for (const { label, link, count } of [...items, ...widgets]) {
    const prior = groups.get(label);
    const selected = prior && (prior.count || !count) ? prior.link : link;
    groups.set(label, { link: selected, count: (prior?.count ?? 0) + count });
  }
  return Array.from(groups, ([label, { count, link }]) => ({
    label: label + (count > 1 ? " × " + count : ""),
    link,
    active: count > 0,
  }));
}

export type Stage = "草稿" | "未开始" | "进行中" | "已结束" | "已取消";
export function eventStage(event: OwnedEvent, now: number): Stage {
  if (event.status === "draft") return "草稿";
  if (event.status === "cancelled") return "已取消";
  if (event.info.time_pending) return "未开始";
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

  return problems;
}

export function pendingTasks(setup: Setup) {
  const issues = new Map<string, string[]>();
  for (const { activity_id, message } of setup.issues) {
    const prior = issues.get(activity_id) ?? [];
    issues.set(activity_id, [...prior, message]);
  }
  return captions(setup.activities, (row) => row.title)
    .filter((item) => item.open && (issues.has(item.id) || item.configured === false))
    .map((item) => {
      const block = blockDefinition(item.kind);
      const hidden = hasMemberPage(block) && item.configured === false;
      const advice = issues.get(item.id)?.join(" ") ?? "请检查本板块和关联板块的设置。";
      return {
        ...item,
        message: (hidden ? "参加者暂时看不到。" : "") + advice,
        href: "#event-activity-" + item.id,
        icon: block.icon,
      };
    });
}

function registrationHint(event: OwnedEvent) {
  if (event.pending_count) return "通过或不通过后，撤销时间结束才会发站内通知。";
  if (event.join_policy === "roster") return "只限名单上的人，核对后就能报名，不受人数限制。";
  const state = invitationStatus(event);
  if (state.registration === "closed") return "报名已截止，可在设置中修改。";
  if (state.registration === "paused") return "普通报名已暂停，可在设置中恢复。";
  if (!event.info.capacity) return "人数不限，继续转发吧。";
  const left = event.info.capacity - event.member_count;
  if (left > 0) return "还能来 " + left + " 人，转发一次看看。";
  if (!waitlistEnabled(event.info)) return "名额已满，候补已关闭。";
  return event.join_policy === "approval"
    ? "名额已满，仍可申请。" + capacityHint(state) + "。"
    : "名额满了，后来的人会排候补。";
}

type Gate = ActivityList["items"][number];
function linkedSession(gate: Gate, list: ActivityList) {
  const scheduleId = gate.links.sessions;
  const selected = "item_id" in gate.config ? gate.config.item_id : undefined;
  if (!scheduleId && !selected) return true;
  const schedule = list.items.find((item) => item.id === scheduleId);
  if (!schedule?.open || !blockDefinition(schedule.kind).provides.includes("sessions"))
    return false;
  const { config } = schedule;
  return (
    "items" in config &&
    Array.isArray(config.items) &&
    config.items.some((item) => item.id === selected)
  );
}

export function attendance(list: ActivityList | undefined, setup?: Setup, now = Date.now()) {
  if (!list || list.role !== "organizer") return;
  const present = new Set<string>();
  const desks = list.items.flatMap((item) => {
    const block = blockDefinition(item.kind);
    if (!block.provides.includes("attendees") || !("checked_in_at" in item.data)) return [];
    const rows = item.data.present?.filter((row) => !row.historical) ?? [];
    for (const row of rows) present.add(row.user_id);
    if (!block.actions.scan?.includes("member")) return [];
    const summary = setup?.activities.find((row) => row.id === item.id);
    const ready =
      item.open && linkedSession(item, list) && entryConfigured(summary ?? item, setup?.issues);
    const from = "opens_at" in item.config ? item.config.opens_at : null;
    return [
      {
        id: item.id,
        title: item.title,
        session: item.data.session_label,
        ready,
        opening: from ? Date.parse(from) : 0,
      },
    ];
  });
  const marked = captions(desks, (row) => row.session || row.title);
  const scheduled = marked.filter((row) => row.ready && row.opening > now);
  const nextAt = scheduled.length ? Math.min(...scheduled.map((row) => row.opening)) : undefined;
  return {
    desks: marked.filter((row) => row.ready && row.opening <= now),
    here: present.size,
    ...(nextAt ? { nextAt } : {}),
  };
}
export type Attendance = NonNullable<ReturnType<typeof attendance>>;

export function liveSteps(plan: PhaseSchedule) {
  return captions(plan.phases, (step) => step.label).filter(
    (step) => phaseAttributes(plan.template_id, step).period === "live",
  );
}

export function progress(plan?: PhaseSchedule) {
  if (!plan) return {};
  const steps = liveSteps(plan);
  const list = captions(plan.phases, (step) => step.label);
  const index = list.findIndex((step) => step.id === plan.current_phase);
  const current = list[index];
  const next = list.slice(index + 1).find((step) => steps.some((item) => item.id === step.id));
  return { current, next, opening: !current || current.id === steps.at(0)?.id };
}

export type Priority = {
  title: string;
  href: string;
  hint: string;
  headline: string;
  alternative?: { title: string; href: string };
};
function advance(event: OwnedEvent, plan?: PhaseSchedule) {
  const { next } = progress(plan);
  if (!plan || plan.legacy) return { title: "查看活动步骤", href: "#event-steps" };
  if (next) return { title: "进入“" + next.caption + "”", href: "#event-next" };
  return event.is_owner
    ? { title: "结束活动", href: "#event-home-end" }
    : { title: "查看现场板块", href: "#event-activities" };
}

function livePriority(event: OwnedEvent, plan?: PhaseSchedule, visits?: Attendance): Priority {
  const { current, opening } = progress(plan);
  const headline = plan?.in_gap ? "自由交流" : (current?.caption ?? "活动现场");
  const step = advance(event, plan);
  const missing = Math.max(0, event.member_count - (visits?.here ?? 0));
  if (visits?.desks.length && missing > 0 && opening) {
    return {
      headline,
      hint: visits.here + " 人到了，还差 " + missing + " 人。",
      title: "打开签到码",
      href: "#event-code",
      alternative: step,
    };
  }
  return {
    headline,
    hint: plan?.legacy
      ? "原步骤已保留，确认升级后可以切换。"
      : plan
        ? "参加者手机上现在显示“" + headline + "”。"
        : "正在读取活动步骤…",
    ...step,
  };
}

export function awaitingApplications(
  event: OwnedEvent,
  roster: Pick<RosterState, "overview" | "readError">,
) {
  if (event.status !== "published" || roster.readError) return 0;
  return roster.overview?.awaiting ?? 0;
}

function registrationPriority(event: OwnedEvent, awaiting: number): Priority {
  const prefix = event.info.time_pending ? "时间待定。" : "";
  const invite = { title: "发邀请", href: "#event-invite" };
  const verify = { title: "去核对名单", href: "#event-roster" };
  const headline = awaiting + " 份名单申请待核对";
  if (event.pending_count)
    return {
      title: "去审核",
      href: "#event-members",
      hint: prefix + registrationHint(event),
      headline: event.pending_count + " 个人等你审核",
      alternative: awaiting
        ? { ...verify, title: "另有 " + headline }
        : { ...invite, title: "再叫一些人来" },
    };
  if (awaiting)
    return {
      ...verify,
      headline,
      hint: prefix + "请当面核对申请人的身份，逐份处理。",
    };
  return {
    ...invite,
    hint: prefix + registrationHint(event),
    headline: "已经有 " + event.member_count + " 人报名",
  };
}

export function afterPublish(
  event: OwnedEvent,
  stage: Stage,
  plan?: PhaseSchedule,
  visits?: Attendance,
  awaiting = 0,
): Priority {
  if (stage === "已取消")
    return {
      headline: "活动已取消",
      title: "查看记录与导出",
      href: "#event-report",
      hint: event.cancellation?.reason || "报名、签到和找人已停止，名单和记录保留。",
    };
  if (stage === "已结束")
    return {
      title: "发回顾",
      href: "#event-recap",
      headline: visits ? (visits.here ? visits.here + " 个人来过" : "未记录签到") : "本场已结束",
      hint: "趁大家还记得，发一份回顾。",
      alternative: event.is_owner
        ? { title: "照这场再办一次", href: "#event-home-duplicate" }
        : undefined,
    };
  if (stage === "进行中") return livePriority(event, plan, visits);
  return registrationPriority(event, awaiting);
}
