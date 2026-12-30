import type { EventGate } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { log } from "@jiaoji/service-kit";
import { promotable, promoteWaiting } from "./queue";
import { checkHost, checkHosts, type HostCheck } from "./registration";
import type { SignupRuntime } from "./runtime";
import type { Transaction } from "./types";

// 只让撤销时确有空位的刷新事件触发补偿。普通职责变更、预约、递补消息均不会重启队列。
export const resumeKey = (eventId: string) => "resume-waitlist:" + eventId;

export async function resumeWaitlist(
  runtime: SignupRuntime,
  tx: Transaction,
  eventId: string,
  key: string,
  snapshot: () => Promise<EventGate | undefined>,
) {
  if (key !== resumeKey(eventId)) return;
  const before = await snapshot();
  if (before?.id !== eventId || !(await promotable(runtime, tx, before)).length) return;
  // 消费组已开启事务，获取场次锁之前在同一连接里核对，不在持锁期间等待账号服务。
  const host = (await checkHosts(runtime, tx, [eventId])).get(eventId)!;
  await finishPromotion(runtime, tx, eventId, host);
}

async function finishPromotion(
  runtime: SignupRuntime,
  tx: Transaction,
  eventId: string,
  host: HostCheck,
) {
  const current = await runtime.events.lockedGate(tx, eventId);
  try {
    await host(tx);
  } catch (error) {
    if (error instanceof AppError && error.code === "conflict") return;
    throw error;
  }
  await promoteWaiting(runtime, tx, current);
}

export async function resumeAfterUndo(runtime: SignupRuntime, event: EventGate) {
  try {
    const ready = await runtime.db.transaction((tx) => promotable(runtime, tx, event));
    if (!ready.length) return;
    const host = await checkHost(runtime, event.id);
    await runtime.db.transaction((tx) => finishPromotion(runtime, tx, event.id, host));
  } catch (error) {
    // 撤销与补偿事件均已落库。立刻尝试失败时仍返回撤销成功，由消费组重试。
    log("warn", "撤销已生效，候补递补待重试", {
      code: error instanceof AppError ? error.code : "internal",
    });
  }
}
