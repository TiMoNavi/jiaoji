import { notifyDecisions } from "./decisions";
import type { SignupRuntime } from "./runtime";
import type { EventDuty, EventGate, MemberState } from "@jiaoji/schema";
import { announce, assertAdmission, assertSeat, gate, lockEvent } from "./access";
import { AppError } from "@jiaoji/server";
import { memberRow, notFound } from "./members";
import { needsRegistration, withRegistration } from "./registration";
import { eventMembers } from "../db";
import { registrationState } from "@jiaoji/policy";
import { and, eq, sql } from "drizzle-orm";

/** 主办方名单里核对上的人：直接入场。被移出过的仍然进不来 */
export async function admit(
  runtime: SignupRuntime,
  userId: string,
  eventId: string,
  duties: EventDuty[],
) {
  const { clock } = runtime;

  const event = await gate(runtime, eventId);
  if (!event) throw notFound();
  await withRegistration<void>(runtime, eventId, userId, async (tx, checked) => {
    const member = await memberRow(tx, eventId, userId);
    if (member?.state === "removed") {
      throw new AppError("forbidden", "主办方已经把你移出这场活动");
    }
    const now = clock();
    assertAdmission(event, now);
    if (member?.state !== "active" && !checked) return needsRegistration;
    const existing = member?.state === "active" ? member.duties : [];
    const merged = [...new Set([...existing, ...duties])];
    const joinedAt = member?.state === "active" ? member.joinedAt : now;
    await tx
      .insert(eventMembers)
      .values({ eventId, userId, state: "active", joinedAt, duties: merged })
      .onConflictDoUpdate({
        target: [eventMembers.eventId, eventMembers.userId],
        set: { state: "active", joinedAt, duties: merged },
      });
    if (member?.state === "pending") await notifyDecisions(tx, eventId, [userId], now);
    if (member?.state !== "active") await announce(tx, eventId, userId, "active");
  });
}

export async function join(
  runtime: SignupRuntime,
  userId: string,
  code: string,
): Promise<{ state: MemberState }> {
  const start = performance.now();
  const { event, token } = await runtime.events.beginJoin({ invite_code: code });
  try {
    if (!event || event.status !== "published") throw new AppError("not_found", "邀请码无效");
    return await register(runtime, userId, event, start);
  } finally {
    await releaseJoin(runtime, token);
  }
}

async function releaseJoin(runtime: SignupRuntime, token: string) {
  const release = () => runtime.events.finishJoin({ token });
  try {
    await release();
  } catch {
    try {
      await release();
    } catch {
      throw new AppError(
        "unavailable",
        "报名结果还需核对，请刷新活动查看进度。再次报名不会重复占位",
      );
    }
  }
}

function checkDeadline(start: number) {
  if (performance.now() >= start + 30_000)
    throw new AppError("conflict", "本次报名超时，请刷新后重试");
}

async function register(runtime: SignupRuntime, userId: string, event: EventGate, start: number) {
  const { clock } = runtime;
  return withRegistration<{ state: MemberState }>(
    runtime,
    event.id,
    userId,
    async (tx, checked) => {
      checkDeadline(start);
      const member = await memberRow(tx, event.id, userId);
      if (member?.state === "removed") {
        throw new AppError("forbidden", "主办方已经把你移出这场活动");
      }
      if (member && member.state !== "left") return { state: member.state as MemberState };
      const now = clock();
      assertAdmission(event, now);
      if (event.join_policy === "roster")
        throw new AppError("forbidden", "这场活动仅限名单上的人加入，请先完成名单核验");
      const registration = registrationState(event, now);
      if (registration === "paused") throw new AppError("conflict", "主办方暂时停止了报名");
      if (registration === "closed") throw new AppError("conflict", "报名已经截止");
      await assertSeat(tx, event);
      if (!checked) return needsRegistration;
      const state: MemberState = event.join_policy === "approval" ? "pending" : "active";
      const joinedAt = state === "active" ? now : null;
      // 取得活动锁后才记本次申请时间；重新申请排到队尾，重复点击在上面直接返回。
      const createdAt = sql`clock_timestamp()`;
      await tx
        .insert(eventMembers)
        .values({ eventId: event.id, userId, state, joinedAt, createdAt })
        .onConflictDoUpdate({
          target: [eventMembers.eventId, eventMembers.userId],
          set: { state, joinedAt, createdAt: sql`excluded.created_at`, duties: [] },
        });
      await announce(tx, event.id, userId, state);
      checkDeadline(start);
      return { state };
    },
  );
}

export async function leave(runtime: SignupRuntime, userId: string, eventId: string) {
  const { db } = runtime;

  await db.transaction(async (tx) => {
    await lockEvent(tx, eventId);
    const member = await memberRow(tx, eventId, userId);
    if (!member) throw notFound();
    if (member.role === "organizer") throw new AppError("conflict", "主办方不能退出自己的活动");
    if (member.state === "left" || member.state === "removed") return;
    await tx
      .update(eventMembers)
      .set({ state: "left", duties: [], admissionId: sql`gen_random_uuid()` })
      .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, userId)));
    await announce(tx, eventId, userId, "left");
  });
}
