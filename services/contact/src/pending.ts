import type { Db } from "@jiaoji/db";
import { and, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { contactGrants as grants } from "./db";
import { grantFields } from "./notifications";
import { access, actionable, type Directory } from "./scope";

export function involving(userId: string, peerId?: string) {
  return or(
    and(eq(grants.requesterId, userId), peerId ? eq(grants.targetId, peerId) : undefined),
    and(eq(grants.targetId, userId), peerId ? eq(grants.requesterId, peerId) : undefined),
  );
}

/** 核对期间可能有人撤回、回应或补留言。以核对后再读的状态为准，仅积压分组需要判断有无留言。 */
export async function checkedPending(
  db: Db,
  sources: Directory,
  selected: SQL | undefined,
  classify = false,
) {
  const filter = and(
    selected,
    eq(grants.status, "pending"),
    eq(grants.via, "request"),
    isNull(grants.revokedAt),
  );
  const candidates = await db
    .select({
      id: grants.id,
      eventId: grants.eventId,
      requesterId: grants.requesterId,
      targetId: grants.targetId,
    })
    .from(grants)
    .where(filter);
  if (!candidates.length) return [];
  const scope = await access(sources, candidates);
  const known = new Set(candidates.map((row) => row.id));
  const hasMessage = classify
    ? sql<boolean>`coalesce(${grants.message}, '') ~ '[^[:space:]]'`
    : sql<boolean>`false`;
  const rows = await db
    .select({ ...grantFields, hasMessage })
    .from(grants)
    .where(filter);
  return rows.filter((row) => known.has(row.id) && actionable(scope, row));
}

/** 只给刷卡页必要的请求编号和方向，不读收件箱中的留言、渠道或交换记录。 */
export async function requestList(db: Db, sources: Directory, userId: string, eventId: string) {
  const rows = await checkedPending(
    db,
    sources,
    and(eq(grants.eventId, eventId), involving(userId)),
  );
  const incoming = [],
    outgoing = [];
  for (const row of rows) {
    const ref = { id: row.id, event_id: eventId, status: "pending" as const };
    if (row.targetId === userId) incoming.push({ ...ref, requesterId: row.requesterId });
    else outgoing.push({ ...ref, targetId: row.targetId });
  }
  return { incoming, outgoing };
}

type Recipient = { event_id: string; user_id: string };
type Reference = { target_id: string; version: number };
function received({ event_id, user_id }: Recipient) {
  return and(eq(grants.eventId, event_id), eq(grants.targetId, user_id));
}

export async function incomingSource(
  db: Db,
  sources: Directory,
  input: Recipient & { grant_id: string },
) {
  const [row] = await checkedPending(
    db,
    sources,
    and(received(input), eq(grants.id, input.grant_id)),
  );
  return { sender_id: row?.requesterId ?? null };
}

export async function availableIntroductions(
  db: Db,
  sources: Directory,
  input: Recipient & { targets: Reference[] },
) {
  const versions = new Set(input.targets.map((t) => t.target_id.toLowerCase() + ":" + t.version));
  const filter = and(
    received(input),
    inArray(
      grants.id,
      input.targets.map((t) => t.target_id),
    ),
  );
  const rows = await checkedPending(db, sources, filter);
  const available = rows.flatMap((row) => {
    const version = row.createdAt.getTime();
    return versions.has(row.id + ":" + version) ? [{ target_id: row.id, version }] : [];
  });
  return { available };
}
