import type { RosterRuntime } from "./runtime";
import type { RosterImport, RosterMethod, RosterOverview } from "@jiaoji/schema";
import { manager, record, settings } from "./access";
import { entries, rosters } from "../db";
import { asc, eq } from "drizzle-orm";
import { readSheet } from "../sheet";
import { decode, parse, suggest } from "./columns";

import type { Entry } from "./types";
type Transaction = Parameters<Parameters<RosterRuntime["db"]["transaction"]>[0]>[0];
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
    settings(runtime, eventId),
    db.select().from(entries).where(eq(entries.eventId, eventId)).orderBy(asc(entries.id)),
  ]);
  const names = await claimantNames(identity, rows);
  await record(runtime, eventId, userId, "view");
  return {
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

/** 再次导入按同一个人更新；已认领的行不动 */
async function saveImportSettings(
  tx: Transaction,
  eventId: string,
  userId: string,
  methods: RosterImport["methods"],
  clock: RosterRuntime["clock"],
) {
  const config = {
    methods: [...new Set(methods)],
    createdBy: userId,
    updatedAt: clock(),
  };
  await tx
    .insert(rosters)
    .values({ eventId, ...config })
    .onConflictDoUpdate({ target: rosters.eventId, set: config });
}

export async function importRoster(
  runtime: RosterRuntime,
  userId: string,
  eventId: string,
  input: RosterImport,
) {
  const { db, clock } = runtime;

  await manager(runtime, userId, eventId);
  const { good, issues } = await parse(runtime, input);
  const counts = await db.transaction(async (tx) => {
    await saveImportSettings(tx, eventId, userId, input.methods, clock);
    const existing = new Map(
      (await tx.select().from(entries).where(eq(entries.eventId, eventId))).map((row) => [
        row.identityKey,
        row,
      ]),
    );
    let added = 0;
    let updated = 0;
    let skipped = 0;
    for (const row of good) {
      const old = existing.get(row.identityKey);
      if (old?.status === "claimed") skipped += 1;
      else if (old) {
        await tx.update(entries).set(row).where(eq(entries.id, old.id));
        updated += 1;
      } else {
        await tx.insert(entries).values({ eventId, ...row });
        added += 1;
      }
    }
    return { added, updated, skipped };
  });
  await record(runtime, eventId, userId, "import");
  return { ...counts, issues: issues.slice(0, 100) };
}
