import type { Db } from "@jiaoji/db";
import type { CONTACT_EXCHANGE, CONTACT_INTERNAL, InternalApi } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { contactGrants } from "./db";
import { grantFields } from "./notifications";
import { access, actionable, inScope, type Directory } from "./scope";

function directory(sources?: Directory) {
  if (!sources) throw new AppError("unavailable", "暂时无法核对活动资格，请稍后重试");
  return sources;
}

type Queries = Pick<
  InternalApi<typeof CONTACT_INTERNAL>,
  keyof typeof CONTACT_EXCHANGE | "pending"
>;

/** 只核对本场和账号信息。外部核验期间可能已同意、忽略或撤回，回到本服务再确认。 */
async function counts(db: Db, sources: Directory, ids: string[], eventId?: string) {
  const totals = new Map(ids.map((id) => [id.toLowerCase(), 0]));
  if (!totals.size) return [];
  const filter = and(
    inArray(contactGrants.targetId, [...totals.keys()]),
    eventId === undefined ? undefined : eq(contactGrants.eventId, eventId),
    eq(contactGrants.status, "pending"),
    eq(contactGrants.via, "request"),
    isNull(contactGrants.revokedAt),
  );
  const candidates = await db
    .select({
      id: contactGrants.id,
      eventId: contactGrants.eventId,
      requesterId: contactGrants.requesterId,
      targetId: contactGrants.targetId,
    })
    .from(contactGrants)
    .where(filter);
  if (candidates.length) {
    const scope = await access(sources, candidates);
    const known = new Set(candidates.map((row) => row.id));
    const requests = await db.select(grantFields).from(contactGrants).where(filter);
    for (const row of requests) {
      if (!known.has(row.id) || !actionable(scope, row)) continue;
      totals.set(row.targetId, (totals.get(row.targetId) ?? 0) + 1);
    }
  }
  return [...totals].map(([user_id, count]) => ({ user_id, count }));
}

type SourceInput = Parameters<Queries["meetingSource"]>[0];

/** 在核对双方资格之后重读介绍，期间可能已撤销授权、注销或清理。 */
async function currentSource(
  db: Db,
  sources: Directory | undefined,
  { user_id, event_id, grant_id }: SourceInput,
  purpose: "meeting" | "introduction",
) {
  const sender = eq(contactGrants.requesterId, user_id);
  const filter = and(
    eq(contactGrants.id, grant_id),
    eq(contactGrants.eventId, event_id),
    purpose === "meeting" ? or(sender, eq(contactGrants.targetId, user_id)) : sender,
    purpose === "meeting"
      ? eq(contactGrants.status, "accepted")
      : inArray(contactGrants.status, ["pending", "ignored", "accepted"]),
    eq(contactGrants.via, "request"),
    isNull(contactGrants.revokedAt),
  );
  const [grant] = await db.select(grantFields).from(contactGrants).where(filter);
  if (!grant) return;
  const scope = await access(directory(sources), [grant]);
  if (!inScope(scope, grant)) return;
  const [current] = await db
    .select({ ...grantFields, recommendationId: contactGrants.recommendationId })
    .from(contactGrants)
    .where(filter);
  return current && inScope(scope, current) ? current : undefined;
}

export function exchangeQueries(db: Db, sources?: Directory): Queries {
  return {
    async meetingSource(input) {
      const grant = await currentSource(db, sources, input, "meeting");
      return { accepted: Boolean(grant), recommendation_id: grant?.recommendationId ?? null };
    },
    async pending({ event_id, user_id }) {
      const [row] = await counts(db, directory(sources), [user_id], event_id);
      return { count: row!.count };
    },
    async pendingIntroductions({ user_ids }) {
      return { items: await counts(db, directory(sources), user_ids) };
    },
    async introductionSource(input) {
      const grant = await currentSource(db, sources, input, "introduction");
      return {
        found: Boolean(grant),
        accepted: grant?.status === "accepted",
        recommendation_id: grant?.recommendationId ?? null,
      };
    },
  };
}
