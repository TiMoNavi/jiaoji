import {
  applicationDraftPath,
  applicationTopicsPath,
  ApplicationSource,
  ApplicationTopics,
  ApplicationDraft,
  ApplicationDraftInput,
  storyDraftPath,
  StoryDraftInput,
  StoryDrafts,
  skillChartPath,
  SkillChart,
  SkillChartRef,
} from "@jiaoji/schema";
import { api, ApiFailure } from "./api";

function deadline(signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(20_000);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

export async function readApplicationTopics(input: ApplicationSource, signal?: AbortSignal) {
  const args = ApplicationSource.parse(input);
  const raw = await api(applicationTopicsPath, "POST", args, deadline(signal));
  const result = ApplicationTopics.safeParse(raw);
  if (!result.success) throw new ApiFailure("unavailable", "暂时没能确认话题，可以自己写申请。");
  return result.data;
}

export async function draftApplication(input: ApplicationDraftInput, signal?: AbortSignal) {
  const args = ApplicationDraftInput.parse(input);
  const raw = await api(applicationDraftPath, "POST", args, deadline(signal));
  const result = ApplicationDraft.safeParse(raw);
  if (!result.success) throw new ApiFailure("unavailable", "暂时没写好，请自己写或重试");
  return result.data;
}

export async function draftStories(input: StoryDraftInput, signal?: AbortSignal) {
  const args = StoryDraftInput.parse(input);
  const raw = await api(storyDraftPath, "POST", args, deadline(signal));
  const result = StoryDrafts.safeParse(raw);
  if (
    !result.success ||
    result.data.draft_version !== args.draft_version ||
    result.data.items.some((item) => !args.fact_ids.includes(item.fact_id)) ||
    new Set(result.data.items.map((item) => item.fact_id)).size !== result.data.items.length
  )
    throw new ApiFailure("conflict", "经历有变化，请刷新草稿后重新核对");
  return result.data;
}

export async function readSkillChart(ref: SkillChartRef, signal?: AbortSignal) {
  const args = SkillChartRef.parse(ref);
  const raw = await api(skillChartPath(args.conversation_id), "POST", args, deadline(signal));
  const result = SkillChart.safeParse(raw);
  if (
    !result.success ||
    result.data.kind !== args.kind ||
    (args.person_id && !result.data.people.some((p) => !p.self && p.id === args.person_id))
  )
    throw new ApiFailure("unavailable", "图表暂时无法核对，请重新提问");
  return result.data;
}
