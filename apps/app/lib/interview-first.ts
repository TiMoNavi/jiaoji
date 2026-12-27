import { api } from "@jiaoji/api-client";
import {
  ProfileFirstStep,
  SaveProfileFirstStep,
  Uuid,
  type EventSummary,
  type MyEvents,
} from "@jiaoji/schema";
import { activeEvents, eventPhase } from "@jiaoji/web-kit/lib/session";
import { draftPath } from "@jiaoji/feature-profile/use-draft";

export function interviewEvent(events: MyEvents, query: URLSearchParams): EventSummary | null {
  const requested = query.getAll("event");
  const id = Uuid.safeParse(requested[0]);
  if (requested.length !== 1 || !id.success) return null;
  return activeEvents(events).find((row) => row.id === id.data.toLowerCase()) ?? null;
}

export function opening(event: EventSummary | null) {
  return [
    event && eventPhase(event) !== "ended"
      ? `我参加的活动是「${event.title}」。`
      : "请按本人的通用清单访谈。",
    "请先核对我已保存的快填和已授权的访谈资料。只读我勾选的材料，不外搜，也不把本场需要写进画像。",
    "从我做过的一件事开始，问清我的分工，再聊怎么合作。没交材料就从我本人说过的经历或兴趣开始。",
    "请按活动场景一次只问一个问题，已回答的不要重复。把原话、材料和推断分开，推断及我能提供的帮助都请我确认。",
  ].join("");
}

export async function loadFirstStep(signal: AbortSignal, eventId?: string) {
  const data = await api<unknown>(draftPath("first-step", eventId), "GET", undefined, signal);
  return checked(data);
}

function checked(data: unknown) {
  const parsed = ProfileFirstStep.safeParse(data);
  if (!parsed.success) throw new Error("暂时无法核对画像和材料，请重新读取。");
  return parsed.data;
}

export async function saveFirstStep(input: SaveProfileFirstStep, eventId?: string) {
  if (!SaveProfileFirstStep.safeParse(input).success)
    throw new Error("请检查输入长度和所选资料，再保存。");
  const data = await api<unknown>(
    draftPath("first-step", eventId),
    "PUT",
    input,
    AbortSignal.timeout(15000),
  );
  const result = checked(data);
  if (result.draft_version < input.draft_version) throw new Error("草稿有变化，请重新读取后核对。");
  return result;
}
