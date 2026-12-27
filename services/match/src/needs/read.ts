import type { Db } from "@jiaoji/db";
import type { EventNeed, MemberNeed, MemberNeeds } from "@jiaoji/schema";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { needs, type NeedRow } from "../db";
import { retentionPeriod, type NeedScope } from "./access";

export function forOwner(scope: NeedScope) {
  return and(
    eq(needs.eventId, scope.eventId),
    eq(needs.userId, scope.userId),
    eq(needs.admissionId, scope.admissionId),
  );
}

function signal({ id, version, text, category }: NeedRow): MemberNeed {
  return { id, version, text, category };
}

function active(row: NeedRow, scope: NeedScope, now: Date) {
  return !row.stoppedAt && +now < scope.ends && (!row.expiresAt || row.expiresAt > now);
}

export function personal(row: NeedRow, scope: NeedScope, now: Date): EventNeed {
  return {
    ...signal(row),
    status: row.stoppedAt ? "stopped" : active(row, scope, now) ? "active" : "expired",
    visibility: row.visibility,
    expires_at: row.expiresAt?.toISOString() ?? null,
  };
}

export async function personalList(db: Db, scope: NeedScope, clock: () => Date) {
  if (+clock() >= scope.ends + retentionPeriod) return { writable: false, items: [] };
  const rows = await db
    .select()
    .from(needs)
    .where(forOwner(scope))
    .orderBy(asc(needs.createdAt), asc(needs.id));
  const now = clock();
  const items =
    +now >= scope.ends + retentionPeriod ? [] : rows.map((row) => personal(row, scope, now));
  return { writable: +now < scope.ends, items };
}

async function current(
  db: Db,
  scope: NeedScope,
  ids: string[],
  clock: () => Date,
  publicOnly: boolean,
) {
  const users = ids.filter((id) => scope.admissions.has(id));
  if (!users.length || +clock() >= scope.ends) return [];
  const rows = await db
    .select()
    .from(needs)
    .where(
      and(
        eq(needs.eventId, scope.eventId),
        inArray(needs.userId, users),
        isNull(needs.stoppedAt),
        publicOnly ? eq(needs.visibility, "members") : undefined,
      ),
    )
    .orderBy(asc(needs.createdAt), asc(needs.id));
  const now = clock();
  return rows.filter(
    (row) => row.admissionId === scope.admissions.get(row.userId) && active(row, scope, now),
  );
}

export async function memberList(
  db: Db,
  scope: NeedScope,
  id: string,
  clock: () => Date,
): Promise<MemberNeeds> {
  const rows = await current(db, scope, [id], clock, true);
  return { items: rows.map(signal) };
}

/** 仅限 match 本地排序。私密项、存在私密项这个事实都不能序列化到解释、记录或模型输入。 */
export class NeedEvidence {
  #rank: MemberNeed[] = [];
  #memberTexts: string[] = [];
  #hasPrivate = false;
  readonly cite: MemberNeed[] = [];

  get rank() {
    return this.#rank;
  }
  // 刷卡按人可见的单项展示。与反向理由分开，混合可见性时也绝不把私密项传给读者。
  get memberTexts(): readonly string[] {
    return this.#memberTexts;
  }
  get hasPrivate() {
    return this.#hasPrivate;
  }

  add(row: NeedRow) {
    const item = signal(row);
    this.#rank.push(item);
    if (row.visibility !== "members") this.#hasPrivate = true;
    else this.#memberTexts.push(item.text);
    // 同一人同时有公开和私密需要，也不对他做任何反向提示。
    if (this.#hasPrivate) this.cite.length = 0;
    else this.cite.push(item);
  }
}

export async function ranking(db: Db, scope: NeedScope, ids: string[], clock: () => Date) {
  const rows = await current(db, scope, ids, clock, false);
  const result = new Map<string, NeedEvidence>();
  for (const row of rows) {
    const evidence = result.get(row.userId) ?? new NeedEvidence();
    evidence.add(row);
    result.set(row.userId, evidence);
  }
  return result;
}
