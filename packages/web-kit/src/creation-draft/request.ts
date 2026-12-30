import { api } from "@jiaoji/api-client";
import {
  CreationDraft,
  creationDraftPath,
  Uuid,
  type CreationDraftInput,
  type DraftDescription,
} from "@jiaoji/schema";
import { matchesPageAccount } from "../lib/session";

export type DraftValues = Readonly<Record<string, string>>;
export type DraftScope = { eventId: string; activityId: string };
export type LegacyRequest = (idea: string, signal: AbortSignal) => Promise<CreationDraft>;

export function verifiedFields(spec: DraftDescription, input: CreationDraftInput, raw: unknown) {
  const draft = CreationDraft.safeParse(raw);
  if (!draft.success || draft.data.id !== spec.id)
    throw new Error("起草结果不完整，请重试或直接填写。");
  const fields = draft.data.fields.filter((field) => {
    const definition = spec.fields.find((f) => f.key === field.key);
    if (!definition || definition.policy === "manual" || field.value.length > definition.length)
      return false;
    if (field.origin === "said") return input.idea.includes(field.value);
    if (definition.policy !== "suggest") return false;
    if (field.origin === "ai") return !field.quote;
    return input.choices?.some((c) => c.key === field.key && c.value === field.value);
  });
  if (
    !fields.length ||
    spec.fields.some(
      (f) => f.required && f.policy === "suggest" && !fields.some((v) => v.key === f.key),
    )
  )
    throw new Error("没有可核对的建议，可以直接填写。");
  return fields;
}

export async function draftOwner(signal: AbortSignal) {
  const account = await api<{ id: string }>("/account/me", "GET", undefined, signal);
  if (!Uuid.safeParse(account.id).success || !matchesPageAccount(account.id))
    throw new Error("登录账号已变化，请刷新页面再核对。");
  return account.id;
}

export async function requestDraft(
  spec: DraftDescription,
  input: CreationDraftInput,
  controller: AbortController,
  legacy?: LegacyRequest,
) {
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(45000)]);
  if (legacy && spec.id === spec.host && !input.choices?.length) {
    return verifiedFields(spec, input, await legacy(input.idea, signal));
  }
  const expected_user_id = input.event_id ? await draftOwner(signal) : undefined;
  const raw = await api(creationDraftPath, "POST", { ...input, expected_user_id }, signal);
  return verifiedFields(spec, input, raw);
}
