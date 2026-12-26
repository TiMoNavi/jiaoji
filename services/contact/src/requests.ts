import type { Db } from "@jiaoji/db";
import { AppError } from "@jiaoji/server";
import { and, eq, inArray, sql } from "drizzle-orm";
import { contactGrants } from "./db";
import { grantFields, queueIntroduction } from "./notifications";

interface IntroductionRequest {
  requesterId: string;
  targetId: string;
  message: string;
  eventId: string;
}
type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

async function activeRequest(tx: Transaction, request: IntroductionRequest) {
  const [active] = await tx
    .select({ id: contactGrants.id, status: contactGrants.status })
    .from(contactGrants)
    .where(
      and(
        eq(contactGrants.requesterId, request.requesterId),
        eq(contactGrants.targetId, request.targetId),
        inArray(contactGrants.status, ["pending", "accepted"]),
      ),
    )
    .limit(1);
  return active;
}

async function checkReverseRequest(tx: Transaction, request: IntroductionRequest) {
  const [reverse] = await tx
    .select({ id: contactGrants.id })
    .from(contactGrants)
    .where(
      and(
        eq(contactGrants.requesterId, request.targetId),
        eq(contactGrants.targetId, request.requesterId),
        eq(contactGrants.status, "pending"),
      ),
    )
    .limit(1);
  if (reverse) throw new AppError("conflict", "对方已向你发出请求，请在收件箱中处理");
}

export async function sendIntroduction(db: Db, request: IntroductionRequest) {
  return db.transaction(async (tx) => {
    // 唯一约束不区分方向，两人同时点击也必须按同一顺序检查。
    const pair = [request.requesterId, request.targetId]
      .map((id) => id.toLowerCase())
      .sort()
      .join(":");
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"contact:" + pair}))`);
    const active = await activeRequest(tx, request);
    if (active) return { ...active, already_sent: true };
    await checkReverseRequest(tx, request);
    const [grant] = await tx
      .insert(contactGrants)
      .values({ ...request, via: "request", status: "pending" })
      .returning(grantFields);
    await queueIntroduction(tx, grant!);
    return { id: grant!.id, status: grant!.status, already_sent: false };
  });
}

export async function decideIntroduction(
  db: Db,
  userId: string,
  id: string,
  decision: "accepted" | "ignored",
) {
  await db.transaction(async (tx) => {
    const target = and(eq(contactGrants.id, id), eq(contactGrants.targetId, userId));
    const [grant] = await tx
      .select({ status: contactGrants.status })
      .from(contactGrants)
      .where(target)
      .for("update");
    if (!grant) throw new AppError("not_found", "找不到这条请求");
    if (grant.status !== "pending") throw new AppError("conflict", "这条请求已经处理过了");
    const [updated] = await tx
      .update(contactGrants)
      .set({ status: decision, decidedAt: new Date() })
      .where(target)
      .returning(grantFields);
    if (decision === "accepted") await queueIntroduction(tx, updated!);
  });
}
