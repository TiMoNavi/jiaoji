import { draftStories } from "@jiaoji/api-client";
import {
  Uuid,
  isStoryExtract,
  storySource,
  type ConfirmedSummary,
  type ProfileData,
} from "@jiaoji/schema";
import type { DraftView } from "./use-draft";

export type SummaryTarget = {
  accountId?: string;
  draftVersion?: number;
  eventId?: string;
};

export function sourcesForReview(draft: DraftView | null, target: SummaryTarget) {
  const { accountId, eventId, draftVersion } = target;
  if (!draft || !accountId || draft.owner_id !== accountId || draft.draft_version !== draftVersion)
    return [];
  const profile = draft.profile;
  return profile.facts.flatMap((fact) => {
    const shown = profile.layout.blocks.some(
      (block) => !block.hidden && block.type === fact.block && block.factIds.includes(fact.id),
    );
    const source = shown && storySource(fact, eventId);
    if (!source) return [];
    return [{ id: fact.id, rev: fact.rev, source }];
  });
}

type Originals = ReturnType<typeof sourcesForReview>;
export type Suggestion = { item: ConfirmedSummary; source: string; chosen: boolean };

export async function requestSummaries(
  target: SummaryTarget,
  originals: Originals,
  signal: AbortSignal,
) {
  const { accountId, draftVersion, eventId } = target;
  if (!Uuid.safeParse(accountId).success) throw new Error("请重新打开本人的画像再起草。");
  if (draftVersion === undefined) throw new Error("草稿还没载入，请稍后重试。");
  const choices: Suggestion[] = [];
  for (let index = 0; index < originals.length; index += 24) {
    signal.throwIfAborted();
    const batch = originals.slice(index, index + 24);
    const input = {
      owner_id: accountId,
      draft_version: draftVersion,
      event_id: eventId,
      fact_ids: batch.map((fact) => fact.id),
    };
    const result = await draftStories(input, signal);
    signal.throwIfAborted();
    for (const item of result.items) {
      const original = batch.find((fact) => item.fact_id === fact.id && item.rev === fact.rev);
      if (!original || !isStoryExtract(original.source, item.text))
        throw new Error("经历有变化，请刷新草稿再试。");
      choices.push({ item, source: original.source, chosen: false });
    }
  }
  return choices;
}

/** 只在卡片预览中临时叠加本人勾选的短句。原文和权限来自服务端复核后的当前读者视图。 */
export function summaryPreview(
  profile: ProfileData,
  confirmed: ConfirmedSummary[],
  eventId?: string,
) {
  const facts = profile.facts.map((fact) => {
    const item = confirmed.find((row) => row.fact_id === fact.id && row.rev === fact.rev);
    if (!item || !isStoryExtract(storySource(fact, eventId), item.text)) return fact;
    return { ...fact, cardSummary: item.text };
  });
  return { ...profile, facts };
}
