import {
  blockDefinition,
  findBlock,
  templatePhase,
  type MemberHome,
  type PhaseGuide,
} from "@jiaoji/schema";
import type { HomeData } from "./sources";
import { entryFor, selectedSlot, unavailable, type HomeSlot, type Prompt } from "./entry";
import { profileFor } from "./features";

type Main = MemberHome["main"];
type Step = Main["steps"][number];
type Button = Main["button"];

function alternative(data: HomeData, button?: Prompt): PhaseGuide {
  const prompt =
    button ??
    (data.event.announcement.trim()
      ? { label: "查看活动公告", target: "announcement" as const }
      : { label: "查看活动信息", target: "info" as const });
  const entry = findBlock(prompt.target);
  const steps: Prompt[] = [
    { target: "registration", label: "核对入场信息" },
    { target: "info", label: "查看活动安排" },
    prompt,
  ];
  return {
    headline: prompt.label,
    button: prompt,
    via: "discover",
    focus: entry ? [entry.kind] : [],
    steps:
      data.phase?.guide?.steps.map(
        (_, index) => steps[index] ?? { target: "info" as const, label: "查看活动详情" },
      ) ?? steps,
  };
}

function hidden(data: HomeData, slots: HomeSlot[], prompt: Prompt) {
  const settings = data.event.settings.entrances;
  if (prompt.target === "profile" && settings?.profile === false) return true;
  if (prompt.target === "recommend" && settings?.people === false) return true;
  if (prompt.target === "registration" && data.member.role !== "member") return true;
  return unavailable(slots, prompt);
}

function safeHeadline(data: HomeData, slots: HomeSlot[], guide: PhaseGuide) {
  const template = data.event.template_id;
  if (template && templatePhase(template, data.phase?.id)?.guide.headline === guide.headline)
    return guide.headline;
  const visible = slots.filter(({ value }) => !["closed", "unavailable"].includes(value.status));
  const missing =
    guide.steps.some((step) => hidden(data, visible, step)) ||
    guide.focus.some((kind) => !visible.some(({ value }) => value.kind === kind)) ||
    guide.focus_ids?.some(
      (id) => !visible.some(({ value }) => value.instance_id === id.toLowerCase()),
    ) ||
    hidden(data, visible, guide.button);
  // 主按钮可以继续用，主办方写的标题却可能提到已撤下的小步骤或重点实例。
  return missing ? buttonFor(data, slots, guide.button).label : guide.headline;
}

function guideFor(data: HomeData, slots: HomeSlot[]) {
  const guide = data.phase?.guide;
  if (!guide) return alternative(data);
  const { target, activity_id } = guide.button;
  if (hidden(data, slots, guide.button)) {
    const fallback = activity_id ? undefined : entryFor(target)?.fallback?.(slots);
    return alternative(data, fallback && !hidden(data, slots, fallback) ? fallback : undefined);
  }
  const slot = selectedSlot(slots, guide.button);
  const template = data.event.template_id;
  const fallback = template && templatePhase(template, data.phase?.id)?.readOnlyFallback;
  if (slot?.state.readOnly && fallback && fallback.target === target) {
    return alternative(data, { ...fallback, activity_id });
  }
  const companion = findBlock(target)?.home.closedCompanion;
  if (
    companion &&
    guide.steps.some((step) => step.target === companion.kind && hidden(data, slots, step))
  )
    return { ...guide, headline: companion.headline };
  return { ...guide, headline: safeHeadline(data, slots, guide) };
}

function destination(prompt: Prompt, slots: HomeSlot[]): Prompt {
  const selected = selectedSlot(slots, prompt);
  const repeated = slots.filter((item) => item.value.kind === prompt.target).length > 1;
  return selected && (prompt.activity_id || repeated)
    ? { ...prompt, activity_id: selected.value.instance_id }
    : prompt;
}

function buttonFor(data: HomeData, slots: HomeSlot[], prompt: Prompt): Button {
  const { target } = prompt;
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
  const slot = selectedSlot(slots, prompt);
  if (!slot) return prompt;
  const { state, value } = slot;
  if (value.status === "unavailable") return { label: "重新查看本段进度", target: "retry" };
  const action = destination(prompt, slots);
  if (value.status === "upcoming") return { ...action, label: "查看开放时间" };
  if (value.status === "blocked") {
    if (state.blockedBy && !hidden(data, slots, state.blockedBy)) return state.blockedBy;
    return { ...action, label: "查看参与条件" };
  }
  const { resultButton } = blockDefinition(value.kind).home;
  const result = value.activity?.actions.includes("results") ? resultButton : undefined;
  return { ...action, label: result ?? state.button ?? prompt.label };
}

function stepProgress(
  data: HomeData,
  slots: HomeSlot[],
  guide: PhaseGuide,
  index: number,
): Step["progress"] {
  const prompt = guide.steps[index]!;
  if (hidden(data, slots, prompt)) return "closed";
  const slot = selectedSlot(slots, prompt);
  if (slot?.value.status === "unavailable") return "unavailable";
  const keys = guide.steps.map(
    (step) => selectedSlot(slots, step)?.value.instance_id ?? step.target,
  );
  const key = keys[index]!;
  // 同一实例的几条提示，只在它能证明的那一步打勾。
  const measured = slot?.state.measureLast ? keys.lastIndexOf(key) : keys.indexOf(key);
  if (index !== measured) return "suggested";
  if (prompt.target === "registration") return "done";
  if (prompt.target === "profile") {
    if (!data.profile) return "unavailable";
    return data.profile.state === "published" ? "done" : "pending";
  }
  if (slot?.state.done === undefined) return "suggested";
  return slot.state.done ? "done" : "pending";
}

function visibleStep(data: HomeData, slots: HomeSlot[], guide: PhaseGuide, index: number): Step {
  const step = guide.steps[index]!;
  const progress = stepProgress(data, slots, guide, index);
  if (progress !== "closed" && (progress !== "unavailable" || step.target === "profile"))
    return { ...destination(step, slots), progress };
  const labels = entryFor(guide.button.target)?.substitutes;
  if (labels?.length)
    return {
      ...destination(guide.button, slots),
      label: labels[index % labels.length]!,
      progress: "suggested",
    };
  const hints = [
    "确认活动时间和地点",
    "查看活动安排",
    "核对接下来的安排",
    "查看活动详情",
    "回顾活动安排",
  ];
  return { target: "info", label: hints[index] ?? "查看活动详情", progress: "suggested" };
}

function remaining({ event }: HomeData) {
  if (event.ended || !event.next_phase_at) return null;
  return Math.max(0, Math.ceil((Date.parse(event.next_phase_at) - Date.parse(event.as_of)) / 1000));
}

export function guidance(data: HomeData, slots: HomeSlot[]): Main {
  const guide = guideFor(data, slots);
  const button = buttonFor(data, slots, guide.button);
  const redirected = button.target !== guide.button.target;
  const ids = new Set(guide.focus_ids?.map((id) => id.toLowerCase()));
  for (const { value } of slots) {
    const focused = redirected
      ? button.target === value.kind &&
        (!button.activity_id || value.instance_id === button.activity_id)
      : guide.focus.includes(value.kind) || ids.has(value.instance_id ?? "");
    value.focus = value.status !== "closed" && value.status !== "unavailable" && focused;
  }
  return {
    headline: guide.headline,
    skippable: true,
    remaining_seconds: remaining(data),
    steps: guide.steps.map((_, index) => visibleStep(data, slots, guide, index)),
    button,
  };
}
