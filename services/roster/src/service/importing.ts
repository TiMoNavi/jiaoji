import type { RosterRuntime } from "./runtime";
import type { RosterImport } from "@jiaoji/schema";
import { manager } from "./access";
import {
  claimReservations,
  entries,
  rosters,
  studentApplications,
  registrationClearances,
} from "../db";
import { and, eq, inArray, ne, notInArray, sql } from "drizzle-orm";
import { readSheet } from "../sheet";
import { AppError } from "@jiaoji/server";
import { decode, identifiers, parse, suggest } from "./columns";

import type { Transaction } from "./types";
import { changeRoster } from "./settings";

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
    .delete(registrationClearances)
    .where(
      and(
        eq(registrationClearances.eventId, eventId),
        input.admits === false
          ? undefined
          : notInArray(registrationClearances.method, config.methods),
      ),
    );
  await tx
    .insert(rosters)
    .values({ eventId, ...config })
    .onConflictDoUpdate({ target: rosters.eventId, set: config });
}

type IncomingRows = Awaited<ReturnType<typeof parse>>["good"];

async function checkExisting(tx: Transaction, eventId: string, rows: IncomingRows) {
  const previous = await tx
    .select({
      id: entries.id,
      name: sql<string>`${entries.prefill}->>'name'`,
      identityKey: entries.identityKey,
      studentId: entries.studentId,
      phoneDigest: entries.phoneDigest,
      emailDigest: entries.emailDigest,
      status: entries.status,
    })
    .from(entries)
    .where(eq(entries.eventId, eventId));
  const owners = new Map<string, string>();
  for (const row of previous) {
    for (const key of identifiers(row)) owners.set(key, row.identityKey);
  }
  for (const row of rows) {
    if (identifiers(row).some((key) => owners.has(key) && owners.get(key) !== row.identityKey))
      throw new AppError(
        "conflict",
        "核验字段与已导入的另一人重复，请核对手机号、邮箱和学号后重导",
      );
  }
  return new Map(previous.map((row) => [row.identityKey, row]));
}

type Existing = Awaited<ReturnType<typeof checkExisting>>;

// 同一学号可能换人。核验信息已改时，旧链接、核验码和审批操作不能指向新资料。
async function clearChangedProofs(tx: Transaction, existing: Existing, rows: IncomingRows) {
  const changed = rows.flatMap((row) => {
    const prior = existing.get(row.identityKey);
    if (!prior) return [];
    const unchanged =
      prior.name === row.prefill.name &&
      prior.studentId === row.studentId &&
      prior.emailDigest === row.emailDigest &&
      prior.phoneDigest === row.phoneDigest;
    return unchanged ? [] : [prior.id];
  });
  if (!changed.length) return;
  await tx
    .update(entries)
    .set({ codeDigest: null, linkDigest: null })
    .where(inArray(entries.id, changed));
  await tx.delete(registrationClearances).where(inArray(registrationClearances.entryId, changed));
  await tx.delete(studentApplications).where(inArray(studentApplications.entryId, changed));
  // changeRoster 已挡住所有进行中的确认，这里只剩已过期的旧凭据记录。
  await tx.delete(claimReservations).where(inArray(claimReservations.entryId, changed));
}

/** 重复导入不改已认领的行，核验信息相同的行保留原凭据。 */
async function saveRows(tx: Transaction, eventId: string, rows: IncomingRows) {
  const existing = await checkExisting(tx, eventId, rows);
  const writable = rows.filter((row) => existing.get(row.identityKey)?.status !== "claimed");
  if (writable.length) {
    await clearChangedProofs(tx, existing, writable);
    await tx
      .insert(entries)
      .values(writable.map((row) => ({ eventId, ...row })))
      .onConflictDoUpdate({
        target: [entries.eventId, entries.identityKey],
        set: {
          studentId: sql`excluded.student_id`,
          className: sql`excluded.class_name`,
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
