import type { Db } from "@jiaoji/db";
import { ExpectedRegistration, type RosterEvent } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, eq, inArray, notInArray } from "drizzle-orm";
import { accessLog, entries } from "../db";
import { formAt } from "../forms/storage";
import { isCreator, settings } from "./access";
import { enrollment } from "./readiness";
import type { RosterRuntime } from "./runtime";
import type { Transaction } from "./types";

const changed = () => new AppError("conflict", "报名资料已变更，请回到原活动核对名单和报名问题");
const reads = ["view", "read_registration_answers", "export_reconciliation"];
const writes = () => notInArray(accessLog.action, reads);

// 管理员注销会删掉其操作记录，认领人注销会删掉对应行。都不能让原回执重新生效。
export async function eraseClaimsAndLogs(db: Pick<Db, "delete" | "update">, userId: string) {
  const claimed = await db
    .delete(entries)
    .where(eq(entries.claimedBy, userId))
    .returning({ eventId: entries.eventId });
  const edits = await db
    .delete(accessLog)
    .where(and(eq(accessLog.actorId, userId), writes()))
    .returning({ eventId: accessLog.eventId });
  await db
    .delete(accessLog)
    .where(and(eq(accessLog.actorId, userId), inArray(accessLog.action, reads)));
  const affected = [...new Set([...edits, ...claimed].map((item) => item.eventId))];
  if (affected.length)
    await db
      .update(accessLog)
      .set({ action: "superseded_initial_import" })
      .where(and(eq(accessLog.action, "initial_import"), inArray(accessLog.eventId, affected)));
}

// 管理者可能先删掉再重导，也可能在同一毫秒内连续修改。按写入次数核对，不比时间。
async function changes(tx: Transaction, eventId: string) {
  return tx
    .select({ id: accessLog.id, action: accessLog.action, actor: accessLog.actorId })
    .from(accessLog)
    .where(and(eq(accessLog.eventId, eventId), writes()))
    .limit(2);
}

// 只锁唯一的首写行。注销会先删管理者的操作再作废首写，不能倒过来等两行。
async function originalImport(tx: Transaction, receipt: string) {
  const [row] = await tx
    .select({ id: accessLog.id })
    .from(accessLog)
    .where(and(eq(accessLog.id, receipt), eq(accessLog.action, "initial_import")))
    .for("share");
  return Boolean(row);
}

type Config = Awaited<ReturnType<typeof settings>>;

async function originalRegistration(
  tx: Transaction,
  eventId: string,
  config: Config,
): Promise<ExpectedRegistration | null> {
  const [change, another] = await changes(tx, eventId);
  if (another) return null;
  const form = await formAt(tx, eventId);
  if (config) {
    if (
      form ||
      change?.action !== "initial_import" ||
      !config.admits ||
      change.actor !== config.createdBy ||
      config.methods.some((method) => method !== "phone" && method !== "student") ||
      !(await originalImport(tx, change.id)) ||
      !(await enrollment(tx, eventId)).ready
    )
      return null;
    return { form_version: 0, roster_receipt: change.id };
  }
  const [entry] = await tx
    .select({ id: entries.id })
    .from(entries)
    .where(eq(entries.eventId, eventId))
    .limit(1);
  if (entry) return null;
  if (form) {
    if (
      change?.action !== "initial_form" ||
      form.version !== 1 ||
      !form.enabled ||
      !form.questions.some((question) => question.active)
    )
      return null;
  } else if (change) return null;
  return { form_version: form?.version ?? 0, roster_receipt: null };
}

/** 由创建和发布流程持有场次锁调用，回执只比对本场写入记录，不参与入场。 */
export async function verifyRegistration(
  tx: Transaction,
  eventId: string,
  expected: ExpectedRegistration,
) {
  if (!ExpectedRegistration.safeParse(expected).success) throw changed();
  const original = await originalRegistration(tx, eventId, await settings(tx, eventId));
  if (
    !original ||
    original.form_version !== expected.form_version ||
    original.roster_receipt !== (expected.roster_receipt?.toLowerCase() ?? null)
  )
    throw changed();
}

export async function publishedReceipt(
  runtime: RosterRuntime,
  tx: Transaction,
  event: RosterEvent,
  userId: string,
  config: Config,
) {
  if (
    event.status !== "published" ||
    event.join_policy !== "roster" ||
    config?.createdBy !== userId.toLowerCase() ||
    !(await isCreator(runtime.signups, tx, event.id, userId))
  )
    return;
  return (await originalRegistration(tx, event.id, config))?.roster_receipt ?? undefined;
}

export async function requireEmptyDraft(
  tx: Transaction,
  event: RosterEvent,
  policy: "roster" | "approval",
) {
  if (event.status !== "draft" || event.admissions_closed || event.join_policy !== policy)
    throw new AppError("conflict", "活动或“谁能来”已变更，请回到原活动核对");
  await verifyRegistration(tx, event.id, { roster_receipt: null, form_version: 0 });
}
