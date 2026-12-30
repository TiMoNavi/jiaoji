import { joinOptions, waitlistEnabled, type MemberState, type PublicEvent } from "@jiaoji/schema";

export const waiting = (state: MemberState | null | undefined) =>
  state === "pending" || state === "waitlisted";

export function acceptsRegistration(event: PublicEvent) {
  return (
    event.status !== "cancelled" &&
    event.status !== "draft" &&
    event.join_policy !== "roster" &&
    event.registration === "open" &&
    (!event.full || waitlistEnabled(event.info))
  );
}

export function canApply(event: PublicEvent, ended: boolean, state: MemberState | null) {
  if (event.status === "cancelled" || event.status === "draft") return false;
  if (ended || state === "active" || state === "removed") return false;
  if (waiting(state)) return true;
  if (event.join_policy === "roster") return !event.viewer;
  return acceptsRegistration(event);
}

export function joinLabel(event: PublicEvent, ended: boolean, state: MemberState | null) {
  if (event.status === "cancelled") return "活动已取消";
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

export function signupHint(event: PublicEvent) {
  const queue = waitlistEnabled(event.info);
  if (event.join_policy === "approval")
    return queue ? "由主办方审核。通过时如已满员，会先排候补。" : "提交申请后，等待主办方审核。";
  if (event.full && queue) return "目前名额已满。候补成功后会收到站内通知。";
  return queue ? "有名额就能报名成功，满员后先排候补。" : "请确认是否报名参加这场活动。";
}

export function capacityHint(event: PublicEvent) {
  if (!waitlistEnabled(event.info)) return event.full ? "名额已满" : "报满即止";
  if (event.join_policy === "approval") return "审核通过时满员可候补";
  return event.full ? "已满员，可以排候补" : "满员可候补";
}
