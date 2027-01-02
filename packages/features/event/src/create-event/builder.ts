import { newRequestId } from "@jiaoji/web-kit/lib/utils";
import { api, ApiFailure } from "@jiaoji/api-client";
import {
  EventSuggestion,
  eventTemplate,
  templateMap,
  type EventEdit,
  type EventTemplateId,
  type OwnedEvent,
} from "@jiaoji/schema";

import { readOwnedEvent } from "./response";

export const templates = templateMap((item) => ({ ...item.display, policy: item.setup.join }));

export function templateValues(template: EventTemplateId) {
  const { kind } = eventTemplate(template);
  return { kind, join_policy: templates[template].policy };
}

export function suggestCopy(draft: EventSuggestion) {
  const { title, subtitle, description, keywords, audience } = draft;
  return { title, subtitle, description, keywords: keywords.join(" "), audience };
}

export async function proposal(idea: string, signal = AbortSignal.timeout(45000)) {
  const response = await api<unknown>("/events/ai-draft", "POST", { idea: idea.trim() }, signal);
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

export async function updateEvent(id: string, changes: EventEdit, expected_user_id?: string) {
  const response = await api(
    `/events/${id}`,
    "PATCH",
    { ...changes, expected_user_id },
    AbortSignal.timeout(15000),
  );
  return readOwnedEvent(response, id);
}

async function continueDraft(
  operation: DraftOperation,
  stored: { event: OwnedEvent; source: EventEdit },
  edit: EventEdit,
  owner?: string,
) {
  const changes = changedFields(stored.source, edit);
  if (!Object.keys(changes).length) return stored.event;
  const event = await updateEvent(stored.event.id, changes, owner);
  operation.stored = { event, source: edit };
  return event;
}

export async function submitDraft(
  operation: DraftOperation,
  edit: EventEdit,
  expected_user_id?: string,
) {
  if (operation.stored) return continueDraft(operation, operation.stored, edit, expected_user_id);
  const { template_id, request_id } = operation;
  try {
    const response = await api(
      "/events",
      "POST",
      { ...edit, template_id, request_id, expected_user_id },
      AbortSignal.timeout(15000),
    );
    const saved = readOwnedEvent(response);
    if (operation.uncertain && saved.status !== "draft")
      throw new ApiFailure("conflict", "这场活动已发布，请回到管理页核对。");
    // 原操作可能已落库。重试同一编号会返回原草稿，只补上本人等待期间修改的字段。
    operation.stored = { event: saved, source: operation.uncertain ?? edit };
    return continueDraft(operation, operation.stored, edit, expected_user_id);
  } catch (error) {
    if (error instanceof ApiFailure && ["network", "unavailable", "internal"].includes(error.code))
      operation.uncertain ??= edit;
    throw error;
  }
}
