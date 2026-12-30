import type { RosterApplication, RosterEntry, RosterMethod, RosterOverview } from "@jiaoji/schema";
import { and, asc, eq, isNotNull } from "drizzle-orm";
import { entries, studentApplications } from "../db";
import { lockedManager, manager, record, settings } from "./access";
import { referenceFor } from "./applications";
import { assertRetained } from "./retention";
import { rosterTransaction } from "./locking";
import { publishedReceipt } from "./registration-proof";
import type { RosterRuntime } from "./runtime";
import type { Entry } from "./types";

type Pending = typeof studentApplications.$inferSelect;

async function claimantNames(
  identity: RosterRuntime["identity"],
  rows: Entry[],
  pending: Pending[],
) {
  const ids = [
    ...new Set([
      ...rows.flatMap((row) => (row.claimedBy ? [row.claimedBy] : [])),
      ...pending.map((application) => application.userId),
    ]),
  ];
  const cards = ids.length ? (await identity.cards({ ids })).cards : [];
  return new Map(cards.map((card) => [card.id, card.displayName]));
}

function byEntry(pending: Pending[], names: Map<string, string>) {
  const groups = new Map<string, RosterApplication[]>();
  for (const item of pending) {
    if (!item.entryId) continue;
    const group = groups.get(item.entryId) ?? [];
    group.push({
      id: item.id,
      claimant: names.get(item.userId) ?? "已注销",
      reference: referenceFor(item.eventId, item.userId),
      submitted_at: item.submittedAt.toISOString(),
    });
    groups.set(item.entryId, group);
  }
  return groups;
}

function describe(
  row: Entry,
  names: Map<string, string>,
  applications: RosterApplication[],
): RosterEntry {
  const loneApplicant = applications.length === 1 ? applications[0]!.claimant : null;
  return {
    id: row.id,
    name: String(row.prefill.name ?? ""),
    student_id: row.studentId,
    phone_tail: row.phoneTail,
    duties: row.duties,
    status: applications.length ? "awaiting" : row.status,
    claimant: row.claimedBy ? (names.get(row.claimedBy) ?? "已注销") : loneApplicant,
    applications,
  };
}

function snapshot(runtime: RosterRuntime, eventId: string, userId: string, deadline: number) {
  return rosterTransaction(runtime, eventId, async (tx) => {
    const event = await lockedManager(runtime, tx, { userId, eventId, readOnly: true });
    assertRetained(deadline, runtime.clock());
    await record(tx, eventId, userId, "view", runtime.clock());
    const config = await settings(tx, eventId);
    return {
      config,
      receipt: await publishedReceipt(runtime, tx, event, userId, config),
      rows: await tx
        .select()
        .from(entries)
        .where(eq(entries.eventId, eventId))
        .orderBy(asc(entries.id)),
      pending: await tx
        .select()
        .from(studentApplications)
        .where(
          and(eq(studentApplications.eventId, eventId), isNotNull(studentApplications.entryId)),
        )
        .orderBy(asc(studentApplications.submittedAt), asc(studentApplications.id)),
    };
  });
}

export async function overview(
  runtime: RosterRuntime,
  userId: string,
  eventId: string,
): Promise<RosterOverview> {
  const deadline = await manager(runtime, userId, eventId);
  const { config, rows, pending, receipt } = await snapshot(runtime, eventId, userId, deadline);
  const names = await claimantNames(runtime.identity, rows, pending);
  const groups = byEntry(pending, names);
  assertRetained(deadline, runtime.clock());
  return {
    ...(receipt && { roster_receipt: receipt }),
    admits: config?.admits ?? true,
    methods: (config?.methods ?? []) as RosterMethod[],
    total: rows.length,
    claimed: rows.filter((row) => row.status === "claimed").length,
    awaiting: pending.length,
    entries: rows
      .map((row) => describe(row, names, groups.get(row.id) ?? []))
      .sort(
        (a, b) =>
          Number(b.status === "awaiting") - Number(a.status === "awaiting") ||
          a.name.localeCompare(b.name, "zh-CN"),
      ),
  };
}
