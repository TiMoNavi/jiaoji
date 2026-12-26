import { randomUUID } from "node:crypto";
import { and, eq, gt, lte } from "drizzle-orm";
import { AppError } from "@jiaoji/server";
import { events, joinChecks } from "../db";
import { publishedByCode } from "./invitation";
import { gateOf } from "./presentation";
import type { EventRuntime } from "./runtime";

/** 只在本地读活动时短暂加锁。不同申请可并行，切换成仅名单须等已在途的申请处理完。 */
export function beginJoin(runtime: EventRuntime, code: string) {
  return runtime.db.transaction(async (tx) => {
    const event = await publishedByCode(tx, code, true);
    const eventId = event.id;
    const now = runtime.clock();
    const token = randomUUID();
    await tx
      .delete(joinChecks)
      .where(and(eq(joinChecks.eventId, eventId), lte(joinChecks.until, now)));
    await tx.insert(joinChecks).values({ eventId, token, until: new Date(now.getTime() + 60_000) });
    await tx.update(events).set({ latestJoin: token }).where(eq(events.id, eventId));
    return { event: gateOf(event), token };
  });
}

export async function finishJoin(runtime: EventRuntime, token: string) {
  await runtime.db.delete(joinChecks).where(eq(joinChecks.token, token));
  return {};
}

export async function checkInFlight(runtime: EventRuntime, eventId: string) {
  const [check] = await runtime.db
    .select({ token: joinChecks.token })
    .from(joinChecks)
    .where(and(eq(joinChecks.eventId, eventId), gt(joinChecks.until, runtime.clock())))
    .limit(1);
  if (check) throw new AppError("conflict", "还有报名正在处理，请稍后刷新再切换入场方式");
}
