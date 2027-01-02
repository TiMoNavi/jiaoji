import { api, ApiFailure } from "@jiaoji/api-client";
import { RegistrationReusable, type SaveProfileRegistration } from "@jiaoji/schema";
import { draftPath } from "./draft-path";
import type { DraftView } from "./use-draft";

type Snapshot = Pick<DraftView, "draft_version" | "owner_id"> & { event: { id: string } | null };

function checked(next: DraftView, previous: Snapshot) {
  if (
    !next ||
    next.owner_id !== previous.owner_id ||
    next.event?.id !== previous.event?.id ||
    !Number.isSafeInteger(next.draft_version) ||
    next.draft_version < previous.draft_version ||
    !Array.isArray(next.profile?.facts)
  )
    throw new Error("草稿或活动已经变化，请重新进入核对。");
  return next;
}

async function merge(
  view: Snapshot,
  input: SaveProfileRegistration,
  eventId: string,
  signal: AbortSignal,
) {
  const save = () => api<DraftView>(draftPath("registration", eventId), "PUT", input, signal);
  try {
    return checked(await save(), view);
  } catch (error) {
    if (!(error instanceof ApiFailure) || error.code !== "version_conflict") throw error;
    // 别的页面先更新，或上一次保存成功但回包丢失，只在当前本人草稿上补缺。
    const latest = checked(
      await api<DraftView>(draftPath("draft", eventId), "GET", undefined, signal),
      view,
    );
    const retry = { ...input, draft_version: latest.draft_version };
    return checked(
      await api<DraftView>(draftPath("registration", eventId), "PUT", retry, signal),
      latest,
    );
  }
}

export async function carryRegistration(view: Snapshot, eventId: string, owner: AbortSignal) {
  if (!view.owner_id || view.event?.id !== eventId) return;
  const signal = AbortSignal.any([owner, AbortSignal.timeout(15000)]);
  const path = "/events/" + encodeURIComponent(eventId) + "/roster/form/mine/reusable";
  const result = RegistrationReusable.safeParse(await api<unknown>(path, "GET", undefined, signal));
  if (!result.success || result.data.user_id !== view.owner_id)
    throw new Error("暂时无法核对本人的报名项，请刷新后重试。");
  const answers = result.data.current;
  if (!answers.role && !answers.skills?.length) return;
  const input = { draft_version: view.draft_version, user_id: view.owner_id, answers };
  return merge(view, input, eventId, signal);
}

export function registrationSections(view: DraftView) {
  const items = [
    { key: "role", label: "身份" },
    { key: "skills", label: "会什么" },
  ];
  return items
    .map(({ key, label }) => ({
      label,
      facts: view.profile.facts.filter((item) => view.registration?.[item.id] === key),
    }))
    .filter((section) => section.facts.length > 0);
}
