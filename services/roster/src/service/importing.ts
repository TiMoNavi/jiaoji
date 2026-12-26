import type { RosterRuntime } from "./runtime";
import type { RosterImport, RosterMethod, RosterOverview } from "@jiaoji/schema";
import { manager, record, settings } from "./access";
import { entries, rosters } from "../db";
import { asc, eq, ne, sql } from "drizzle-orm";
import { readSheet } from "../sheet";
import { decode, parse, suggest } from "./columns";

import type { Entry, Transaction } from "./types";
import { changeRoster } from "./settings";

async function claimantNames(identity: RosterRuntime["identity"], rows: Entry[]) {
  const ids = [...new Set(rows.flatMap((row) => (row.claimedBy ? [row.claimedBy] : [])))];
  return new Map(
    (ids.length ? (await identity.cards({ ids })).cards : []).map((card) => [
      card.id,
      card.displayName,
    ]),
  );
}

export async function overview(
  runtime: RosterRuntime,
  userId: string,
  eventId: string,
): Promise<RosterOverview> {
  const { db, identity } = runtime;

  await manager(runtime, userId, eventId);
  const [config, rows] = await Promise.all([
    settings(db, eventId),
    db.select().from(entries).where(eq(entries.eventId, eventId)).orderBy(asc(entries.id)),
  ]);
  const names = await claimantNames(identity, rows);
  await record(runtime, eventId, userId, "view");
  return {
    admits: config?.admits ?? true,
    methods: (config?.methods ?? []) as RosterMethod[],
    total: rows.length,
    claimed: rows.filter((row) => row.status === "claimed").length,
    awaiting: rows.filter((row) => row.status === "awaiting").length,
    entries: rows
      .map((row) => ({
        id: row.id,
        name: String(row.prefill.name ?? ""),
        student_id: row.studentId,
        phone_tail: row.phoneTail,
        duties: row.duties,
        status: row.status,
        claimant: row.claimedBy ? (names.get(row.claimedBy) ?? "已注销") : null,
      }))
      // 要主办方处理的排在前面
      .sort(
        (a, b) =>
          Number(b.status === "awaiting") - Number(a.status === "awaiting") ||
          a.name.localeCompare(b.name, "zh-CN"),
      ),
  };
}

export async function preview(
  runtime: RosterRuntime,
  userId: string,
  eventId: string,
  filename: string,
  content: string,
) {
  await manager(runtime, userId, eventId);
  const { columns, rows } = readSheet(filename, decode(content));
  return { columns, sample: rows.slice(0, 5), total: rows.length, suggested: suggest(columns) };
}

async function saveImportSettings(
  tx: Transaction,
  eventId: string,
  userId: string,
  input: RosterImport,
  now: Date,
) {
  const config = {
    methods: [...new Set(input.methods)],
    createdBy: userId,
    updatedAt: now,
    ...(input.admits === undefined ? {} : { admits: input.admits }),
  };
  await tx
    .insert(rosters)
    .values({ eventId, ...config })
    .onConflictDoUpdate({ target: rosters.eventId, set: config });
}

type IncomingRows = Awaited<ReturnType<typeof parse>>["good"];

/** 批量写入不重置已发凭据和归属。已认领的行即使再次导入也不改。 */
async function saveRows(tx: Transaction, eventId: string, rows: IncomingRows) {
  const previous = await tx
    .select({ key: entries.identityKey, status: entries.status })
    .from(entries)
    .where(eq(entries.eventId, eventId));
  const existing = new Map(previous.map((row) => [row.key, row.status]));
  const writable = rows.filter((row) => existing.get(row.identityKey) !== "claimed");
  if (writable.length) {
    await tx
      .insert(entries)
      .values(writable.map((row) => ({ eventId, ...row })))
      .onConflictDoUpdate({
        target: [entries.eventId, entries.identityKey],
        set: {
          studentId: sql`excluded.student_id`,
          phoneDigest: sql`excluded.phone_digest`,
          phoneTail: sql`excluded.phone_tail`,
          emailDigest: sql`excluded.email_digest`,
          duties: sql`excluded.duties`,
          prefill: sql`excluded.prefill`,
        },
        setWhere: ne(entries.status, "claimed"),
      });
  }
  const updated = writable.filter((row) => existing.has(row.identityKey)).length;
  return { added: writable.length - updated, updated, skipped: rows.length - writable.length };
}

export async function importRoster(
  runtime: RosterRuntime,
  userId: string,
  eventId: string,
  input: RosterImport,
) {
  await manager(runtime, userId, eventId);
  const { good, issues } = await parse(runtime, input);
  const counts = await changeRoster(runtime, { userId, eventId, action: "import" }, async (tx) => {
    await saveImportSettings(tx, eventId, userId, input, runtime.clock());
    return saveRows(tx, eventId, good);
  });
  return { ...counts, issues: issues.slice(0, 100) };
}
