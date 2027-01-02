import {
  joinOptions,
  waitlistEnabled,
  type MemberState,
  type OwnedEvent,
  type PublicEvent,
} from "@jiaoji/schema";

type InvitationState = Pick<
  PublicEvent,
  "status" | "join_policy" | "registration" | "full" | "info" | "viewer"
>;

// 主办方拿到人数和时间，访客拿到服务端算出的状态。普通报名截止和活动结束要分开，前者不影响名单核验。
export function invitationStatus(event: OwnedEvent, now = Date.now()) {
  const { info, status, join_policy } = event;
  const reached = (date: string | null) => date !== null && Date.parse(date) <= now;
  const ended = reached(info.ends_at);
  const registration: PublicEvent["registration"] =
    ended || reached(event.join_deadline)
      ? "closed"
      : event.registration_paused
        ? "paused"
        : "open";
  const full = info.capacity !== null && event.member_count >= info.capacity;
  return { info, status, join_policy, registration, full, ended, viewer: null };
}

export const waiting = (state: MemberState | null | undefined) =>
  state === "pending" || state === "waitlisted";

export function acceptsRegistration(event: InvitationState) {
  return (
    event.status !== "cancelled" &&
    event.status !== "draft" &&
    event.join_policy !== "roster" &&
    event.registration === "open" &&
    (!event.full || waitlistEnabled(event.info))
  );
}

export function canApply(event: InvitationState, ended: boolean, state: MemberState | null) {
  if (event.status === "cancelled" || event.status === "draft") return false;
  if (ended || state === "active" || state === "removed") return false;
  if (waiting(state)) return true;
  if (event.join_policy === "roster") return !event.viewer;
  return acceptsRegistration(event);
}

export function joinLabel(event: InvitationState, ended: boolean, state: MemberState | null) {
  if (event.status === "cancelled") return "活动已取消";
  if (event.status === "draft") return "活动尚未发布";
  if (state === "active") return "已报名";
  if (state === "removed") return "无法报名";
  if (ended) return "活动已结束";
  if (state === "pending") return "待审核 · 查看申请";
  if (state === "waitlisted") return "候补中 · 查看进度";
  if (event.join_policy === "roster") return joinOptions.roster.button;
  if (event.registration === "paused") return "报名暂停中";
  if (event.registration === "closed") return "报名已截止";
  if (event.full && !waitlistEnabled(event.info)) return "名额已满";
  if (event.full && event.join_policy === "open") return "排候补";
  return joinOptions[event.join_policy].button;
}

export function joinHint(event: InvitationState, ended: boolean, state: MemberState | null) {
  if (ended || event.status === "cancelled" || event.status === "draft") return;
  if (state === "removed") return "已被移出。请联系主办方恢复入场资格。";
  if (state !== null && state !== "left") return;
  if (event.join_policy === "roster" || event.registration !== "open") return;
  if (event.full && !waitlistEnabled(event.info))
    return "普通报名暂不接收新候补。请稍后再查看名额，或联系主办方。";
  if (state !== "left") return;
  // 邀请只返回 left，不能据此断定上次申请被拒。
  if (event.join_policy === "approval")
    return "你目前未入场。申请未通过、撤回申请或退出活动后，都可以重新申请。";
  return event.full ? "你可以重新报名排候补。" : "你可以重新报名参加这场活动。";
}

export function signupHint(event: PublicEvent) {
  const queue = waitlistEnabled(event.info);
  if (event.join_policy === "approval")
    return queue ? "由主办方审核。通过时如已满员，会先排候补。" : "提交申请后，等待主办方审核。";
  if (event.full && queue) return "目前名额已满。候补成功后会收到站内通知。";
  return queue ? "有名额就能报名成功，满员后先排候补。" : "请确认是否报名参加这场活动。";
}

export function capacityHint(event: InvitationState) {
  if (!waitlistEnabled(event.info)) return event.full ? "名额已满" : "报满即止";
  if (event.join_policy === "approval") return "审核通过时满员可候补";
  return event.full ? "已满员，可以排候补" : "满员可候补";
}
