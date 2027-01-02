import { createHash, randomUUID } from "node:crypto";
import { SkillChart, SkillChartRef, type ResolvedAssistant, type SseEvent } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { MatchReview } from "../people-check";
import type { MissingPeople } from "./missing";
import type { Reviewer } from "./reviewer";
import { chartEvidence, chartReply, restoreReply, type Passage } from "./index";

type Reader = { id: string; userId: string; matches?: MatchReview };
export type SavedChart = { chart: SkillChartRef; key: string; passage: Passage };
export type ReviewNote = { chartReply?: SavedChart; missingPeople?: MissingPeople };
export type Recorded = SseEvent & ReviewNote;

export function chartEnabled(
  assistant?: ResolvedAssistant,
): assistant is ResolvedAssistant & { event_id: string } {
  return (
    assistant?.purpose !== "activity" &&
    assistant?.enabled === true &&
    !!assistant?.event_id &&
    assistant.tools.includes("match.find") &&
    assistant.tools.includes("ui.show_skills")
  );
}

function unavailable(): never {
  throw new AppError("forbidden", "图表的查看权限已变化，请回到本场重新提问");
}

export async function fetchChart({ matches, userId, id }: Reader, chart: SkillChartRef) {
  if (!matches?.skillChart || chart.conversation_id !== id) unavailable();
  const result = SkillChart.parse(await matches.skillChart({ user_id: userId, chart }));
  if (
    result.kind !== chart.kind ||
    (chart.person_id && result.people.at(-1)?.id !== chart.person_id) ||
    result.people.some((person) => person.self !== (person.id === userId))
  )
    unavailable();
  return result;
}

// 同一目标在名单、引用或计数改变后不能沿用旧结论。随机前缀确保不同批次不会共用标记。
export function chartKey(data: SkillChart, salt: string = randomUUID()) {
  const digest = createHash("sha256")
    .update(salt + JSON.stringify(data))
    .digest("hex");
  return salt + "." + digest;
}

export async function verifyChartReply(
  reader: Reader,
  chart: SkillChartRef,
  key: string,
  text: string,
  question: string,
  reviewer?: Reviewer,
) {
  const result = await fetchChart(reader, chart);
  if (chartKey(result, key.split(".")[0]) !== key) unavailable();
  const data = chartEvidence(result);
  const { passage, text: answer } = await chartReply(reviewer, data, text, question);
  // 核对期间名单或授权可能变了，交付前再比一次同一份资料。
  const latest = await fetchChart(reader, chart);
  if (chartKey(latest, key.split(".")[0]) !== key) unavailable();
  return { text: answer, review: { chart, key, passage } };
}

async function restore(reader: Reader, assistant: ResolvedAssistant, saved: SavedChart) {
  const chart = SkillChartRef.parse(saved.chart);
  if (!chartEnabled(assistant) || chart.event_id !== assistant.event_id) unavailable();
  const current = await fetchChart(reader, chart);
  if (chartKey(current, saved.key.split(".")[0]) !== saved.key) unavailable();
  return restoreReply(chartEvidence(current), saved.passage);
}

// 无论从哪一条事件开始回放，都重新检查该图表本身，尤其是没有推荐记录的全场名单。
export async function restoreChartReplies(
  reader: Reader,
  assistant: ResolvedAssistant,
  events: Recorded[],
) {
  for (const event of events) {
    if (event.type !== "message.delta" || !event.chartReply) continue;
    event.data.delta =
      (await restore(reader, assistant, event.chartReply).catch(() => undefined)) ??
      "图表资料或可见范围已变化，请重新提问。";
  }
}
