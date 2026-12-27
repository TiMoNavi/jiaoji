import type { Db } from "@jiaoji/db";
import type { CONTACT_EXCHANGE, InternalApi } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { contactGrants } from "./db";
import { grantFields } from "./notifications";
import { access, inScope, running, type Directory } from "./scope";

function directory(sources?: Directory) {
  if (!sources) throw new AppError("unavailable", "暂时无法核对活动资格，请稍后重试");
  return sources;
}

async function counts(db: Db, sources: Directory, ids: string[]) {
  const totals = new Map(ids.map((id) => [id.toLowerCase(), 0]));
  if (!totals.size) return [];
  const requests = await db
    .select(grantFields)
    .from(contactGrants)
    .where(
      and(
        inArray(contactGrants.targetId, [...totals.keys()]),
        eq(contactGrants.status, "pending"),
        eq(contactGrants.via, "request"),
        isNull(contactGrants.revokedAt),
      ),
    );
  const scope = await access(sources, requests);
  for (const row of requests) {
    if (!inScope(scope, row) || !running(scope, row.eventId)) continue;
    totals.set(row.targetId, (totals.get(row.targetId) ?? 0) + 1);
  }
  return [...totals].map(([user_id, count]) => ({ user_id, count }));
}

export function exchangeQueries(db: Db, sources?: Directory): InternalApi<typeof CONTACT_EXCHANGE> {
  return {
    async pendingIntroductions({ user_ids }) {
      return { items: await counts(db, directory(sources), user_ids) };
    },
    async introductionSource({ event_id, user_id, grant_id }) {
      const missing = { found: false, accepted: false, recommendation_id: null };
      const [grant] = await db
        .select({ ...grantFields, recommendationId: contactGrants.recommendationId })
        .from(contactGrants)
        .where(
          and(
            eq(contactGrants.id, grant_id),
            eq(contactGrants.eventId, event_id),
            eq(contactGrants.requesterId, user_id),
            eq(contactGrants.via, "request"),
            inArray(contactGrants.status, ["pending", "ignored", "accepted"]),
            isNull(contactGrants.revokedAt),
          ),
        );
      if (!grant) return missing;
      const scope = await access(directory(sources), [grant]);
      if (!inScope(scope, grant)) return missing;
      return {
        found: true,
        accepted: grant.status === "accepted",
        recommendation_id: grant.recommendationId,
      };
    },
  };
}
