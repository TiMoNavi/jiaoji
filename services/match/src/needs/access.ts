import type { Db } from "@jiaoji/db";
import { EventTemplateId, eventTemplate, type NeedVisibility } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { sql } from "drizzle-orm";

interface EventGate {
  id: string;
  status: string;
  ends_at: string | null;
}
interface EventRef {
  event_id: string;
}
interface NeedContext {
  id: string;
  profile: { kind: string; template_id?: string };
}

export interface NeedSources {
  events: {
    gates(input: { event_ids: string[] }): Promise<{ events: EventGate[] }>;
    context(input: EventRef): Promise<{ context: NeedContext | null }>;
  };
  signups: {
    roster(input: EventRef): Promise<{ members: { id: string; admission_id?: string }[] }>;
  };
  identity: {
    cards(input: { ids: string[] }): Promise<{ cards: { id: string; status: string }[] }>;
    isDeleting(input: { user_id: string }): Promise<{ deleting: boolean }>;
  };
}

export interface NeedScope {
  eventId: string;
  userId: string;
  admissionId: string;
  admissions: Map<string, string>;
  ends: number;
}

export const retentionPeriod = 30 * 86_400_000;
export const eventEnd = (gate: EventGate) =>
  gate.ends_at === null ? Infinity : Date.parse(gate.ends_at);

// 注销与在途写入按账号串行。写入拿到锁后再检查账号，避免先删数据又被旧请求写回。
export function lockOwner(tx: Pick<Db, "execute">, userId: string) {
  return tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${"match:needs:" + userId.toLowerCase()}))`,
  );
}

export async function access(
  sources: NeedSources,
  userId: string,
  eventId: string,
  ids: string[] = [],
): Promise<NeedScope> {
  const [{ events }, { members }] = await Promise.all([
    sources.events.gates({ event_ids: [eventId] }),
    sources.signups.roster({ event_id: eventId }),
  ]);
  const gate = events.find((row) => row.id === eventId);
  if (!gate || gate.status !== "published") throw new AppError("not_found", "活动不存在或尚未发布");
  const ends = eventEnd(gate);
  if (Number.isNaN(ends)) throw new AppError("unavailable", "暂时无法确认结束时间，请重试");
  const requested = new Set([userId, ...ids]);
  const admissions = new Map<string, string>();
  for (const { id, admission_id } of members)
    if (requested.has(id) && admission_id) admissions.set(id, admission_id);
  if (!admissions.has(userId)) throw new AppError("forbidden", "请先加入这场活动");
  const { cards } = await sources.identity.cards({ ids: [...admissions.keys()] });
  const active = new Set(cards.filter((card) => card.status === "active").map((card) => card.id));
  for (const id of admissions.keys()) if (!active.has(id)) admissions.delete(id);
  const admissionId = admissions.get(userId);
  if (!admissionId) throw new AppError("forbidden", "账号暂不可用，请重新登录");
  return { userId, eventId, admissionId, admissions, ends };
}

export async function defaultVisibility(
  sources: NeedSources,
  eventId: string,
): Promise<NeedVisibility> {
  const { context } = await sources.events.context({ event_id: eventId });
  if (!context || context.id !== eventId)
    throw new AppError("unavailable", "暂时无法确认活动模板，请稍后重试");
  const template = EventTemplateId.safeParse(context.profile.template_id ?? context.profile.kind);
  if (!template.success) throw new AppError("unavailable", "暂时无法确认活动模板，请稍后重试");
  const { needs_visibility } = eventTemplate(template.data).setup;
  return needs_visibility === "private" ? "recommendation_only" : "members";
}

// 数据库异常可能附带原始 SQL 参数，不能把这些异常交给通用错误日志。
export async function protectNeeds<T>(work: () => Promise<T>) {
  try {
    return await work();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("unavailable", "暂时无法处理本场需要，请稍后重试");
  }
}
