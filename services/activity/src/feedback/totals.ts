import type { FeedbackInput, FeedbackOpinion, FeedbackTopic, ReportSection } from "@jiaoji/schema";
import type { Db } from "@jiaoji/db";
import { AppError } from "@jiaoji/server";
import { widgetId } from "@jiaoji/schema";
import { and, eq } from "drizzle-orm";
import { feedbackTotals } from "../db";
import type { Transaction } from "../service/types";
import { audience, feedbackEntries, type FeedbackRuntime } from "./access";

type Count = typeof feedbackTotals.$inferSelect;
const options: Record<FeedbackOpinion | FeedbackTopic, string> = {
  again: "值得再来",
  okay: "还可以",
  improve: "需要改善",
  process: "流程",
  venue: "场地",
  people: "找人",
};

async function totals(db: Pick<Db, "select">, eventId: string, instanceId: string): Promise<Count> {
  const [values] = await db
    .select()
    .from(feedbackTotals)
    .where(and(eq(feedbackTotals.eventId, eventId), eq(feedbackTotals.instanceId, instanceId)));
  return (
    values ?? {
      eventId,
      instanceId,
      again: 0,
      okay: 0,
      improve: 0,
      process: 0,
      venue: 0,
      people: 0,
    }
  );
}

function adjust(total: Count, answer: FeedbackInput, delta: number) {
  if (answer.opinion) total[answer.opinion] += delta;
  if (answer.topic) total[answer.topic] += delta;
}

// 调用方已取得本场锁。只修改独立分档，不把评价和意见配成一个分组。
export async function replaceCounts(
  tx: Transaction,
  eventId: string,
  instanceId: string,
  before: FeedbackInput | undefined,
  after: FeedbackInput,
) {
  const counts = await totals(tx, eventId, instanceId);
  if (before) adjust(counts, before, -1);
  adjust(counts, after, 1);
  await tx
    .insert(feedbackTotals)
    .values(counts)
    .onConflictDoUpdate({
      target: [feedbackTotals.eventId, feedbackTotals.instanceId],
      set: counts,
    });
}

function small(value: number) {
  return value > 0 && value < 5;
}

function protectedGroup(total: Count, participants: number) {
  const ratings = total.again + total.okay + total.improve;
  const topics = total.process + total.venue + total.people;
  if (!ratings && !topics) return false;
  // 两题都可跳过。不能靠两题总数或与已知成员数的差还原少数未答者。
  return [
    total.again,
    total.okay,
    total.improve,
    total.process,
    total.venue,
    total.people,
    Math.abs(participants - ratings),
    Math.abs(participants - topics),
    Math.abs(ratings - topics),
  ].some(small);
}

/** 仅追加统计栏，不创建导出表，也不提供逐人查询或按分组筛选。 */
export async function feedbackSections(
  runtime: FeedbackRuntime,
  userId: string,
  eventId: string,
): Promise<ReportSection[]> {
  const confirm = () => audience(runtime, eventId.toLowerCase(), userId.toLowerCase());
  const members = await confirm();
  if (members === null) return [];
  const entries = await feedbackEntries(runtime, eventId);
  const original = entries.map((entry) => [widgetId(entry), entry.title]);
  const sections: ReportSection[] = [];
  const labels = new Map<string, number>();
  for (const entry of entries) {
    const title = entry.id ? entry.title : "活动评价";
    const nth = (labels.get(title) ?? 0) + 1;
    labels.set(title, nth);
    const total = await totals(runtime.db, eventId, widgetId(entry));
    const keys = Object.keys(options) as (keyof typeof options)[];
    const metrics = protectedGroup(total, members)
      ? [{ label: "分档人数", value: "少于 5" }]
      : keys.map((key) => ({ label: options[key], value: String(total[key]) }));
    sections.push({ title: nth === 1 ? title : title + " " + nth, metrics });
  }
  const latest = (await feedbackEntries(runtime, eventId)).map((entry) => [
    widgetId(entry),
    entry.title,
  ]);
  if ((await confirm()) !== members || JSON.stringify(original) !== JSON.stringify(latest))
    throw new AppError("conflict", "本场评价入口或参加人数有变化，请刷新后再查看");
  return sections;
}
