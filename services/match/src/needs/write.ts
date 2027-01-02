import type { Db } from "@jiaoji/db";
import type { ChangeEventNeed, CreateEventNeed, StopEventNeed } from "@jiaoji/schema";
import { AppError, redactContacts } from "@jiaoji/server";
import { and, eq } from "drizzle-orm";
import { needs, type NeedRow } from "../db";
import { defaultVisibility, type NeedSources, type NeedScope } from "./access";
import { forOwner, personal } from "./read";

export type NeedTransaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

function validate(input: CreateEventNeed | ChangeEventNeed, scope: NeedScope, now: Date) {
  if (input.text && redactContacts(input.text).text !== input.text)
    throw new AppError("validation_failed", "需要里不要写联系方式，请删去后重试");
  if (input.expires_at) {
    const expires = Date.parse(input.expires_at);
    if (!Number.isFinite(expires) || expires <= +now || expires > scope.ends)
      throw new AppError("validation_failed", "请在现在和活动结束之间选择停止时间");
  }
}

function assertRunning(scope: NeedScope, now: Date) {
  if (+now >= scope.ends) throw new AppError("conflict", "活动已结束，本场需要不能再修改");
}

async function findPrior(tx: NeedTransaction, { userId, eventId }: NeedScope, requestId: string) {
  const [old] = await tx
    .select()
    .from(needs)
    .where(
      and(eq(needs.userId, userId), eq(needs.eventId, eventId), eq(needs.requestId, requestId)),
    );
  return old;
}

export async function add(
  tx: NeedTransaction,
  scope: NeedScope,
  input: CreateEventNeed,
  sources: NeedSources,
  clock: () => Date,
) {
  const { eventId, userId, admissionId } = scope;
  const old = await findPrior(tx, scope, input.request_id);
  assertRunning(scope, clock());
  if (old) {
    if (old.admissionId !== admissionId) throw new AppError("conflict", "已重新入场，请重新填写");
    return personal(old, scope, clock());
  }
  const visibility = input.visibility ?? (await defaultVisibility(sources, eventId));
  const now = clock();
  assertRunning(scope, now);
  validate(input, scope, now);
  const [row] = await tx
    .insert(needs)
    .values({
      eventId,
      userId,
      admissionId,
      visibility,
      requestId: input.request_id,
      text: input.text,
      category: input.category,
      expiresAt: input.expires_at ? new Date(input.expires_at) : null,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  return personal(row!, scope, now);
}

function edits(input: ChangeEventNeed, row: NeedRow, scope: NeedScope, now: Date) {
  validate(input, scope, now);
  const expiry = input.expires_at;
  return {
    text: input.text ?? row.text,
    category: input.category === undefined ? row.category : input.category,
    visibility: input.visibility ?? row.visibility,
    expiresAt: expiry === undefined ? row.expiresAt : expiry ? new Date(expiry) : null,
  };
}

export async function revise(
  tx: NeedTransaction,
  scope: NeedScope,
  id: string,
  change: ChangeEventNeed | StopEventNeed,
  stop: boolean,
  clock: () => Date,
) {
  const where = and(forOwner(scope), eq(needs.id, id));
  const [row] = await tx.select().from(needs).where(where).for("update");
  if (!row) throw new AppError("not_found", "找不到这条本场需要");
  const now = clock();
  assertRunning(scope, now);
  const current = personal(row, scope, now);
  if (stop && row.stoppedAt && [row.version, row.version - 1].includes(change.version))
    return current;
  if (row.version !== change.version)
    throw new AppError("conflict", "这条需要已被修改，请刷新后重试");
  if (current.status !== "active") throw new AppError("conflict", "这条需要已失效，请另写一条");
  const patch = stop ? { stoppedAt: now } : edits(change, row, scope, now);
  const [result] = await tx
    .update(needs)
    .set({ ...patch, version: row.version + 1, updatedAt: now })
    .where(where)
    .returning();
  return personal(result!, scope, now);
}
