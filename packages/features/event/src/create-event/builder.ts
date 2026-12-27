import { newRequestId } from "@jiaoji/web-kit/lib/utils";
import { api, ApiFailure } from "@jiaoji/api-client";
import {
  EventSuggestion,
  type EventEdit,
  type EventTemplateId,
  type JoinPolicy,
  type OwnedEvent,
} from "@jiaoji/schema";

import { readOwnedEvent } from "./response";

type Template = {
  title: string;
  policy: JoinPolicy;
  boards: string;
  prepare: string;
  visibility: string;
};

export const templates: Record<EventTemplateId, Template> = {
  hackathon: {
    title: "黑客松",
    policy: "approval",
    boards: "日程、签到、组队 → 项目看板 → 比赛",
    prepare: "添加日程，从本场成员中指定评委。需要打卡或抽奖时可以另开。",
    visibility: "成员可查看成员列表、在广场发帖。相册开启。",
  },
  academy: {
    title: "学院",
    policy: "roster",
    boards: "日程、签到",
    prepare: "添加日程。仅限名单时，请先导入名单，建议用学号和核验码。",
    visibility: "只有管理者能查看成员列表和发帖。相册关闭。",
  },
  academic: {
    title: "学术会议",
    policy: "open",
    boards: "日程 → 分场签到",
    prepare: "添加日程，为每场签到选择环节。名单可设为只填资料。",
    visibility: "成员可查看成员列表，只有管理者能发帖。相册开启。",
  },
  forum: {
    title: "论坛",
    policy: "approval",
    boards: "日程、签到",
    prepare: "添加日程。受邀嘉宾可通过名单核验入场。",
    visibility: "成员可查看成员列表，只有管理者能发帖。相册关闭。“我需要”默认只用于推荐。",
  },
  casual: {
    title: "休闲活动",
    policy: "open",
    boards: "签到 + 打卡 → 抽奖",
    prepare: "添加打卡任务和奖项，设定参加抽奖的条件。",
    visibility: "成员可查看成员列表、在广场发帖。相册开启。",
  },
  custom: {
    title: "自定义",
    policy: "open",
    boards: "自选现场板块",
    prepare: "按需要开启日程、签到等板块，也可以先不开。",
    visibility: "成员可查看成员列表、在广场发帖。相册开启。",
  },
};

export function templateValues(template: EventTemplateId) {
  const kind = template === "academy" ? ("custom" as const) : template;
  return { kind, join_policy: templates[template].policy };
}

export function suggestCopy(draft: EventSuggestion) {
  const { title, subtitle, description, keywords, audience } = draft;
  return { title, subtitle, description, keywords: keywords.join(" "), audience };
}

export async function proposal(idea: string) {
  const response = await api<unknown>(
    "/events/ai-draft",
    "POST",
    { idea: idea.trim() },
    AbortSignal.timeout(45000),
  );
  const draft = EventSuggestion.safeParse(response);
  if (!draft.success) throw new Error("起草结果不完整，请重试或直接填写。");
  return draft.data;
}

type DraftOperation = {
  template_id: EventTemplateId;
  request_id: string;
  stored?: { event: OwnedEvent; source: EventEdit };
  uncertain?: EventEdit;
};

export function startDraft(template: EventTemplateId): DraftOperation {
  return { template_id: template, request_id: newRequestId() };
}

export function changedFields(previous: EventEdit, next: EventEdit): EventEdit {
  const changes = Object.entries(next).filter(
    ([key, value]) => JSON.stringify(previous[key as keyof EventEdit]) !== JSON.stringify(value),
  );
  return Object.fromEntries(changes);
}

export async function updateEvent(id: string, changes: EventEdit) {
  const response = await api(`/events/${id}`, "PATCH", changes, AbortSignal.timeout(15000));
  return readOwnedEvent(response, id);
}

async function continueDraft(
  operation: DraftOperation,
  stored: { event: OwnedEvent; source: EventEdit },
  edit: EventEdit,
) {
  const changes = changedFields(stored.source, edit);
  if (!Object.keys(changes).length) return stored.event;
  const event = await updateEvent(stored.event.id, changes);
  operation.stored = { event, source: edit };
  return event;
}

export async function submitDraft(operation: DraftOperation, edit: EventEdit) {
  if (operation.stored) return continueDraft(operation, operation.stored, edit);
  const { template_id, request_id } = operation;
  try {
    const response = await api(
      "/events",
      "POST",
      { ...edit, template_id, request_id },
      AbortSignal.timeout(15000),
    );
    const saved = readOwnedEvent(response);
    if (operation.uncertain && saved.status !== "draft")
      throw new ApiFailure("conflict", "这场活动已发布，请回到管理页核对。");
    // 原操作可能已落库。重试同一编号会返回原草稿，只补上本人等待期间修改的字段。
    operation.stored = { event: saved, source: operation.uncertain ?? edit };
    return continueDraft(operation, operation.stored, edit);
  } catch (error) {
    if (error instanceof ApiFailure && ["network", "unavailable", "internal"].includes(error.code))
      operation.uncertain ??= edit;
    throw error;
  }
}
