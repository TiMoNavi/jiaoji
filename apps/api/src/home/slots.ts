import {
  ACTIVITY_KINDS,
  type ActivityHomeModule,
  type ActivityHomeSession,
  type ActivityKind,
  type MemberHome,
  type MemberHomeSlot,
} from "@jiaoji/schema";
import type { HomeData } from "./sources";
import { canFindTeammates } from "./features";

const labels: Record<ActivityKind, string> = {
  schedule: "日程",
  checkin: "签到",
  team: "组队",
  board: "作品",
  contest: "投票",
  tasks: "打卡",
  lottery: "抽奖",
};

function localTime(value: string, zone: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: zone,
    day: "numeric",
    month: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(value));
}

function checkinDetail(item: Extract<ActivityHomeModule, { kind: "checkin" }>, data: HomeData) {
  if (item.checked_in && item.item_id) {
    const signed = new Set(
      data.activity?.modules.flatMap((row) =>
        row.kind === "checkin" &&
        row.checked_in &&
        row.item_id &&
        row.schedule_id === item.schedule_id
          ? [row.item_id]
          : [],
      ),
    );
    return `已签 ${signed.size} 场`;
  }
  if (item.checked_in) return "已签到";
  if (item.actions.includes("scan")) return item.item_id ? "分场签到" : "去扫码";
  return "查记录";
}

function detail(item: ActivityHomeModule, data: HomeData) {
  const { event } = data;
  if (item.status === "upcoming") {
    return item.opens_at ? `待 · ${localTime(item.opens_at, event.time_zone)} 开放` : "尚未到时间";
  }
  if (item.status === "blocked") return item.kind === "lottery" ? "查资格" : "查看参与条件";
  switch (item.kind) {
    case "schedule":
      return event.ended ? "看回顾" : "看安排";
    case "checkin":
      return checkinDetail(item, data);
    case "team":
      if (item.joined) return "我的队伍";
      if (item.applied) return "已申请";
      return item.status === "available" ? "进行中" : "看队伍";
    case "board":
      if (item.status === "readonly" || event.ended) return "全部作品";
      if (item.submitted) return "已提交";
      if (item.closes_at) return `${localTime(item.closes_at, event.time_zone)} 截止`;
      return "看作品";
    case "contest":
      if (item.published) return "看结果";
      if (item.voted) return `已投 ${item.voted} 票`;
      return item.actions.includes("vote") ? "进行中" : "看比赛";
    case "tasks":
      return item.done !== undefined && item.total !== undefined
        ? `${item.done} / ${item.total}`
        : "看任务";
    case "lottery":
      return item.actions.includes("results") || item.won ? "看结果" : "查资格";
  }
}

function preferred(options: ActivityHomeModule[]) {
  return (
    options.find((item) => item.status === "available") ??
    options.find((item) => item.status === "completed") ??
    options[0] ??
    null
  );
}

function checkinFor(options: ActivityHomeModule[], session: ActivityHomeSession | null) {
  const here = options.filter(
    (item) =>
      item.kind === "checkin" &&
      session &&
      item.schedule_id === session.activity_id &&
      item.item_id === session.target_id,
  );
  if (here.length) return preferred(here);
  // 只有明确的全场签到可兜底。关联失效、别厅和已经结束的环节不能顶替当前场次。
  return preferred(
    options.filter((item) => item.kind === "checkin" && item.item_id === null && !item.schedule_id),
  );
}

type Session = ActivityHomeSession | null;

function pickModule(kind: ActivityKind, data: HomeData, session: Session) {
  const options = data.activity?.modules.filter(
    (item) => item.kind === kind && item.status !== "closed",
  );
  if (!options?.length) return null;
  if (kind === "checkin") return checkinFor(options, session);
  if (kind === "schedule") {
    return options.find((item) => item.activity_id === session?.activity_id) ?? preferred(options);
  }
  if (kind === "team") {
    const mine = options.find((item) => canFindTeammates(item, data.event.as_of));
    if (mine) return mine;
  }
  return preferred(options);
}

function activitySlot(kind: ActivityKind, data: HomeData, session: Session): MemberHomeSlot {
  const base = { kind, label: labels[kind], focus: false };
  if (!data.activity)
    return { ...base, status: "unavailable", detail: "暂不可用，请重试", activity: null };
  const item = pickModule(kind, data, session);
  if (!item) return { ...base, status: "closed", detail: "未开启", activity: null };
  const actions =
    item.status === "upcoming" || item.status === "blocked"
      ? item.actions.filter((action) => action === "view")
      : item.actions;
  return {
    ...base,
    status: item.status,
    detail: detail(item, data),
    activity: { ...item, actions },
  };
}

export function plazaAccess({ event, member }: HomeData): MemberHome["plaza"] {
  const { plaza, album } = event.settings;
  const manager = member.role === "organizer" || member.duties.includes("admin");
  return {
    can_post: plaza.enabled && (manager || plaza.posting === "members"),
    album: plaza.enabled && album.enabled,
  };
}

function plazaSlot(data: HomeData): MemberHomeSlot {
  const open = data.event.settings.plaza.enabled;
  const after = data.event.ended || data.phase?.id === "after";
  const detail = after && plazaAccess(data).album ? "相册" : "看动态";
  return {
    kind: "plaza",
    label: "广场",
    status: open ? "available" : "closed",
    focus: false,
    detail: open ? detail : "未开启",
    activity: null,
  };
}

export function ordinarySlots(data: HomeData, session: Session) {
  const slots = ACTIVITY_KINDS.map((kind) => activitySlot(kind, data, session));
  return [...slots, plazaSlot(data)];
}
