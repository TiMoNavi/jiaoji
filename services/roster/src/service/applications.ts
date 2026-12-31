import { createHash } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { AppError } from "@jiaoji/server";
import { and, eq, isNull, type SQL } from "drizzle-orm";
import { entries, studentApplications as applications } from "../db";
import { claimedBy, lockedManager, manager, settings } from "./access";
import { recordRosterChange } from "./changes";
import { checkApplicant, grant } from "./grant";
import { queueClaim, rosterTransaction } from "./locking";
import type { RosterRuntime } from "./runtime";
import { assertRetained } from "./retention";
import { checkPurpose } from "./settings";
import type { Transaction } from "./types";

// 同一账号在同一场的当面核对号。它不依赖输入的学号，也不作为核验凭据。
export function referenceFor(eventId: string, userId: string) {
  const label = createHash("sha256")
    .update(`roster:${eventId.toLowerCase()}:${userId.toLowerCase()}`)
    .digest("hex")
    .slice(0, 12)
    .toUpperCase();
  return [label.slice(0, 4), label.slice(4, 8), label.slice(8)].join("-");
}

const fromApplicant = (eventId: string, userId: string) =>
  and(eq(applications.eventId, eventId), eq(applications.userId, userId));

export async function hasApplication(tx: Transaction, eventId: string, userId: string) {
  return Boolean(
    (
      await tx
        .select({ id: applications.id })
        .from(applications)
        .where(fromApplicant(eventId, userId))
        .limit(1)
    )[0],
  );
}

// 不存在和已被认领的行都只记一次“已提交”，防止从本人页面反查学号。
export async function requestStudent(
  tx: Transaction,
  eventId: string,
  userId: string,
  match: SQL,
  now: Date,
) {
  const [row] = await tx
    .select({ id: entries.id })
    .from(entries)
    .where(and(match, eq(entries.status, "unclaimed")))
    .limit(1);
  const sameRow = row ? eq(applications.entryId, row.id) : isNull(applications.entryId);
  const [prior] = await tx
    .select({ id: applications.id })
    .from(applications)
    .where(and(fromApplicant(eventId, userId), sameRow))
    .limit(1);
  if (prior) return;
  await tx
    .insert(applications)
    .values({ eventId, userId, entryId: row?.id ?? null, submittedAt: now });
  if (row) await recordRosterChange(tx, eventId);
}

// 只凭申请编号审理。名单行号无法区分同名申请人，也可能是旧页面留下的操作。
async function application(database: Pick<Db, "select">, eventId: string, id: string) {
  const [pending] = await database
    .select({ userId: applications.userId, entry: entries })
    .from(applications)
    .innerJoin(entries, eq(entries.id, applications.entryId))
    .where(
      and(
        eq(applications.eventId, eventId),
        eq(applications.id, id),
        eq(entries.eventId, eventId),
        eq(entries.status, "unclaimed"),
      ),
    );
  if (!pending)
    throw new AppError("conflict", "申请已变更或使用了旧名单行号，请刷新名单，核对申请人后再操作");
  return pending;
}

export async function approve(
  runtime: RosterRuntime,
  managerId: string,
  eventId: string,
  applicationId: string,
) {
  await manager(runtime, managerId, eventId);
  const { userId } = await application(runtime.db, eventId, applicationId);
  await queueClaim(runtime, eventId, userId, async () => {
    const { event: prior } = await runtime.events.brief({ event_id: eventId, admission: true });
    if (!prior) throw new AppError("not_found", "活动不存在");
    await checkApplicant(runtime, prior, userId);
    await rosterTransaction(runtime, eventId, async (tx) => {
      const event = await lockedManager(runtime, tx, { userId: managerId, eventId });
      const state = await checkApplicant(runtime, event, userId, tx);
      const config = await settings(tx, eventId);
      if (!config?.methods.includes("student"))
        throw new AppError("conflict", "本场已关闭学号核验，请刷新名单");
      checkPurpose(event, config.admits);
      const { entry, userId: currentUser } = await application(tx, eventId, applicationId);
      if (currentUser !== userId) throw new AppError("conflict", "申请已变更，请刷新名单");
      if (await claimedBy(tx, eventId, userId))
        throw new AppError("conflict", "该申请人已认领，请刷新名单");
      const duties = entry.duties.filter((duty): duty is "guest" => duty === "guest");
      return grant(runtime, tx, {
        entry,
        userId,
        now: runtime.clock(),
        state,
        duties,
        admits: config.admits,
        method: "student",
        managerApproval: true,
        applicationId,
      });
    });
  });
}

export async function reject(
  runtime: RosterRuntime,
  managerId: string,
  eventId: string,
  applicationId: string,
) {
  const deadline = await manager(runtime, managerId, eventId);
  await rosterTransaction(runtime, eventId, async (tx) => {
    await lockedManager(runtime, tx, { userId: managerId, eventId });
    assertRetained(deadline, runtime.clock());
    await application(tx, eventId, applicationId);
    const [rejected] = await tx
      .delete(applications)
      .where(and(eq(applications.eventId, eventId), eq(applications.id, applicationId)))
      .returning({ id: applications.id });
    if (!rejected) throw new AppError("conflict", "申请已变更，请刷新名单");
    await recordRosterChange(tx, eventId);
  });
}
