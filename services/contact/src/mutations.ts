import type { Db } from "@jiaoji/db";
import { AppError } from "@jiaoji/server";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { contactGrants } from "./db";
import { grantFields, queueIntroduction } from "./notifications";
import { involving } from "./pending";
import { confirmEventOpen } from "./requests";
import { access, inScope, now, requireOpen, type ExchangeServices } from "./scope";

export const updateInput = z.union([
  z.strictObject({ decision: z.enum(["accepted", "ignored"]) }),
  z.strictObject({ action: z.literal("defer") }),
  z.strictObject({ action: z.literal("withdraw") }),
  z.strictObject({ action: z.literal("append"), message: z.string().trim().min(1).max(500) }),
]);

type Change = z.infer<typeof updateInput>;
const missing = () => new AppError("not_found", "找不到这条请求");

type Original = Pick<typeof contactGrants.$inferSelect, "message" | "supplemented" | "status">;
function changes(input: Change, original: Original, at: Date) {
  if ("decision" in input) return { status: input.decision, decidedAt: at };
  // 先放着与旧版的忽略分开。无需写入对方可观察到的状态，仍可以回来同意。
  if (input.action === "defer") return null;
  // 主动撤回有本人的决定时间。入场失效时自动清理待处理请求不记决定。
  if (input.action === "withdraw")
    return {
      status: "revoked",
      decidedAt: at,
      revokedAt: at,
      message: null,
      supplemented: false,
      recommendationId: null,
    };
  if (original.supplemented) throw new AppError("conflict", "这条申请已经补充过一次了。");
  const message = original.message?.trim()
    ? original.message + "\n" + input.message
    : input.message;
  return { status: original.status, message, supplemented: true };
}

/** 解除针对原授权编号。关系已独立于场次，活动结束或退场后仍可由任一方解除。 */
export async function disconnect(db: Db, services: ExchangeServices, userId: string, id: string) {
  await db.transaction(async (tx) => {
    const [removed] = await tx
      .update(contactGrants)
      .set({
        status: "disconnected",
        revokedAt: now(services),
        message: null,
        recommendationId: null,
        supplemented: false,
      })
      .where(
        and(
          eq(contactGrants.id, id),
          involving(userId),
          eq(contactGrants.status, "accepted"),
          isNull(contactGrants.revokedAt),
        ),
      )
      .returning({ id: contactGrants.id, eventId: contactGrants.eventId });
    if (!removed) throw new AppError("not_found", "找不到这段好友关系，请刷新后查看。");
    // 已脱离活动的授权已经计入匿名统计，且后续的按场清理不再能找到它。
    if (!removed.eventId) await tx.delete(contactGrants).where(eq(contactGrants.id, id));
  });
}

function updateTarget(userId: string, grantId: string, outgoing: boolean) {
  return and(
    eq(contactGrants.id, grantId),
    eq(outgoing ? contactGrants.requesterId : contactGrants.targetId, userId),
    eq(contactGrants.via, "request"),
  );
}

const changeFields = {
  ...grantFields,
  message: contactGrants.message,
  supplemented: contactGrants.supplemented,
};

export async function updateIntroduction(
  db: Db,
  services: ExchangeServices,
  userId: string,
  grantId: string,
  input: Change,
) {
  const outgoing = "action" in input && input.action !== "defer";
  const target = updateTarget(userId, grantId, outgoing);
  const [initial] = await db.select(grantFields).from(contactGrants).where(target);
  if (!initial?.eventId) throw missing();
  const { eventId } = initial;
  const scope = await access(services, [initial]);
  return db.transaction(async (tx) => {
    const [grant] = await tx.select(changeFields).from(contactGrants).where(target).for("update");
    if (grant?.eventId !== eventId || !inScope(scope, grant)) throw missing();
    if (grant.status !== "pending" && !(outgoing && grant.status === "ignored"))
      throw new AppError("conflict", "这条请求已经处理过了");
    requireOpen(scope, grant.eventId);
    const update = changes(input, grant, now(services));
    if (!update) return { id: grant.id, status: grant.status };
    await confirmEventOpen(tx, scope, eventId);
    const [updated] = await tx
      .update(contactGrants)
      .set(update)
      .where(target)
      .returning(grantFields);
    if (updated!.status === "accepted") await queueIntroduction(tx, updated!);
    return {
      id: updated!.id,
      status: outgoing && updated!.status === "ignored" ? "pending" : updated!.status,
    };
  });
}
