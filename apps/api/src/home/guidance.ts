import { blockDefinition, findBlock } from "@jiaoji/schema";
import type { ActivityHomeModule, MemberHome, MemberHomeSlot, PhaseGuide } from "@jiaoji/schema";
import type { HomeData } from "./sources";
import { plazaAccess } from "./slots";
import { profileFor } from "./features";

type Main = MemberHome["main"];
type Step = Main["steps"][number];
type Target = Step["target"];
type Button = Main["button"];

function alternative(label: string, target: Target, focus: PhaseGuide["focus"] = []): PhaseGuide {
  return {
    headline: label,
    button: { label, target },
    focus,
    via: "discover",
    steps: [
      { target: "registration", label: "核对入场信息" },
      { target: "info", label: "查看活动安排" },
      { target, label },
    ],
  };
}

function basic(data: HomeData) {
  return data.event.announcement.trim()
    ? alternative("查看活动公告", "announcement")
    : alternative("查看活动信息", "info");
}

function participantOnly(data: HomeData, target: Target) {
  return data.member.role !== "member" && (target === "registration" || target === "feedback");
}

function guideFor(data: HomeData, slots: MemberHomeSlot[]) {
  const guide = data.phase?.guide;
  if (!guide) return basic(data);
  const target = guide.button.target;
  if (participantOnly(data, target)) return basic(data);
  if (target === "icebreaker") return guide;
  if (slots.every((slot) => slot.status === "closed")) return basic(data);
  const closed = (kind: MemberHomeSlot["kind"]) =>
    slots.some((slot) => slot.kind === kind && slot.status === "closed");
  const plaza = plazaAccess(data);
  if (target === "contest" && closed("contest") && !closed("board")) {
    return alternative("看作品", "board", ["board"]);
  }
  if (target === "album" && !plaza.album) {
    return closed("plaza") ? basic(data) : alternative("看总结", "plaza", ["plaza"]);
  }
  if (slots.some((slot) => slot.kind === target && slot.status === "closed")) return basic(data);
  const companion = findBlock(target)?.home.closedCompanion;
  if (
    companion &&
    slots.some((slot) => slot.kind === companion.kind && slot.status === "closed") &&
    guide.steps.some((step) => step.target === companion.kind)
  ) {
    return { ...guide, headline: companion.headline };
  }
  if (
    target === "plaza" &&
    !plaza.can_post &&
    data.event.template_id === "custom" &&
    data.phase?.id === "wrap"
  ) {
    return alternative("看广场", "plaza", ["plaza"]);
  }
  return guide;
}

function restricted(item: ActivityHomeModule, slots: MemberHomeSlot[]): Button | undefined {
  const target = item.kind;
  if (item.status === "upcoming") return { label: "查看开放时间", target };
  if (item.status !== "blocked") return;
  const team = slots.find((slot) => slot.kind === "team")?.activity;
  if (
    item.kind === "board" &&
    item.by_team &&
    team?.kind === "team" &&
    !team.joined &&
    team.status === "available"
  ) {
    return { label: "先去组队", target: "team" };
  }
  return { label: "查看参与条件", target };
}

function moduleButton(item: ActivityHomeModule, button: Button): Button {
  const target = item.kind;
  switch (item.kind) {
    case "checkin":
      if (item.checked_in || !item.actions.includes("scan")) return { label: "查签到记录", target };
      break;
    case "team":
      if (item.joined) return { label: "我的队伍", target };
      if (!item.actions.includes("create") && !item.actions.includes("apply"))
        return { label: "看队伍", target };
      break;
    case "board":
      if (item.submitted || !item.actions.includes("submit")) return { label: "看作品", target };
      break;
    case "contest":
      if (item.published) return { label: "看结果", target };
      if (!item.actions.includes("vote") || item.remaining === 0)
        return { label: "看比赛", target };
      break;
    case "tasks":
      if (
        !item.actions.some((action) => ["complete", "ask_staff", "enter_code"].includes(action))
      ) {
        return { label: "查打卡记录", target };
      }
      break;
  }
  const results = blockDefinition(target).home.resultButton;
  return results && item.actions.includes("results") ? { label: results, target } : button;
}

function buttonFor(data: HomeData, slots: MemberHomeSlot[], button: PhaseGuide["button"]): Button {
  const { target } = button;
  if (target === "profile") {
    const profile = profileFor(data);
    return profile.action === "retry"
      ? { label: "重新查看画像", target: "retry" }
      : { label: profile.label, target };
  }
  if (target === "inbox") {
    const count = data.pending?.count;
    return { target, label: count ? `处理 ${count} 个请求` : "看收件箱" };
  }
  if (target === "recommend" && !data.profile) return { label: "重新查看画像", target: "retry" };
  const slot = slots.find((item) => item.kind === target);
  if (slot?.status === "unavailable") return { label: "重新查看本段进度", target: "retry" };
  if (!slot?.activity) return button;
  return restricted(slot.activity, slots) ?? moduleButton(slot.activity, button);
}

function progress(done: boolean | undefined): Step["progress"] {
  if (done === undefined) return "suggested";
  return done ? "done" : "pending";
}

function recorded(item: ActivityHomeModule): Step["progress"] {
  switch (item.kind) {
    case "checkin":
      return progress(item.checked_in);
    case "team":
      return progress(item.joined);
    case "board":
      return progress(item.submitted);
    case "contest":
      return progress(item.voted === undefined ? undefined : item.voted > 0);
    case "tasks":
      return item.total && item.done !== undefined
        ? progress(item.done >= item.total)
        : "suggested";
    default:
      return "suggested";
  }
}

// 相同入口可能有几步。入队只能确认入队那一步，不能推断已定方向或完成分工。
function stepProgress(
  data: HomeData,
  slots: MemberHomeSlot[],
  guide: PhaseGuide,
  index: number,
): Step["progress"] {
  const target = guide.steps[index]!.target;
  if (participantOnly(data, target)) return "closed";
  const slot = slots.find((item) => item.kind === target);
  if (slot?.status === "closed" || slot?.status === "unavailable") return slot.status;
  if (target === "album" && !plazaAccess(data).album) return "closed";
  const targets = guide.steps.map((step) => step.target);
  const measurable =
    target === "board" || target === "tasks"
      ? targets.lastIndexOf(target)
      : targets.indexOf(target);
  if (index !== measurable) return "suggested";
  if (target === "registration") return "done";
  if (target === "profile")
    return data.profile ? progress(data.profile.state === "published") : "unavailable";
  return slot?.activity ? recorded(slot.activity) : "suggested";
}

function remaining({ event }: HomeData) {
  if (event.ended || !event.next_phase_at) return null;
  return Math.max(0, Math.ceil((Date.parse(event.next_phase_at) - Date.parse(event.as_of)) / 1000));
}

function visibleStep(
  data: HomeData,
  slots: MemberHomeSlot[],
  guide: PhaseGuide,
  index: number,
): Step {
  const step = guide.steps[index]!;
  const progress = stepProgress(data, slots, guide, index);
  const hidden = progress === "closed" || (progress === "unavailable" && step.target !== "profile");
  if (!hidden) return { ...step, progress };
  // 不把关闭或暂时无法核对的入口移到小步骤里。破冰只用本机，没开签到也能玩。
  if (guide.button.target === "icebreaker") {
    const label = ["邀请身边的人一起玩", "和新朋友互相介绍", "轮流答题，找个共同点"][index]!;
    return { target: "icebreaker", label, progress: "suggested" };
  }
  const label = ["确认活动时间和地点", "查看活动安排", "核对接下来的安排"][index]!;
  return { target: "info", label, progress: "suggested" };
}

export function guidance(data: HomeData, slots: MemberHomeSlot[]): Main {
  const guide = guideFor(data, slots);
  const button = buttonFor(data, slots, guide.button);
  const step = (index: number) => visibleStep(data, slots, guide, index);
  const focus = button.target !== guide.button.target ? [button.target] : guide.focus;
  for (const slot of slots) {
    slot.focus =
      slot.status !== "closed" && slot.status !== "unavailable" && focus.includes(slot.kind);
  }
  return {
    headline: guide.headline,
    skippable: true,
    remaining_seconds: remaining(data),
    steps: [step(0), step(1), step(2)],
    button,
  };
}
