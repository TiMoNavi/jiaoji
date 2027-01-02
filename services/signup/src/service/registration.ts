import { AppError } from "@jiaoji/server";
import { stopped } from "./access";
import { and, eq, inArray } from "drizzle-orm";
import { eventMembers } from "../db";
import { organizers } from "./membership";
import type { SignupRuntime } from "./runtime";
import type { Transaction } from "./types";

const unavailable = () => new AppError("unavailable", "暂时无法核实主办方状态，请稍后重试");

// 在拿场次锁之前问账号，拿锁后复核仍是同一批创建者。不允许用旧活动的暂停状态推断账号可用。
export async function checkHost(runtime: SignupRuntime, eventId: string) {
  const ids = await organizers(runtime, eventId);
  const cards = ids.length ? await runtime.cardsOf(ids).catch(() => null) : null;
  return verifyHost(runtime, eventId, ids, cards);
}

export type HostCheck = Awaited<ReturnType<typeof checkHost>>;

function verifyHost(
  runtime: SignupRuntime,
  eventId: string,
  ids: string[],
  cards: Awaited<ReturnType<SignupRuntime["cardsOf"]>> | null,
) {
  return async (tx: Transaction) => {
    const current = await organizers(runtime, eventId, tx);
    if (
      !ids.length ||
      !cards ||
      current.length !== ids.length ||
      current.some((id) => !ids.includes(id))
    )
      throw unavailable();
    for (const id of current) {
      const owner = cards.get(id);
      if (owner?.status === "deleting") throw stopped();
      if (owner?.id !== id || owner.status !== "active") throw unavailable();
    }
  };
}

// 注销任务已在消费事务里，取场次锁之前一次查完，不借另一条数据库连接。
export async function checkHosts(runtime: SignupRuntime, tx: Transaction, eventIds: string[]) {
  const rows = await tx
    .select({ eventId: eventMembers.eventId, id: eventMembers.userId })
    .from(eventMembers)
    .where(and(inArray(eventMembers.eventId, eventIds), eq(eventMembers.role, "organizer")));
  const ids = [...new Set(rows.map((row) => row.id))];
  const cards = ids.length ? await runtime.cardsOf(ids).catch(() => null) : null;
  const result = new Map<string, HostCheck>();
  for (const eventId of eventIds) {
    const owners = rows.filter((row) => row.eventId === eventId).map((row) => row.id);
    result.set(eventId, verifyHost(runtime, eventId, owners, cards));
  }
  return result;
}

export async function verified(
  runtime: SignupRuntime,
  tx: Transaction,
  eventId: string,
  userIds: string[],
) {
  const eligible = new Set<string>();
  const busy = () => new AppError("unavailable", "暂时无法核对必填报名题，请稍后重试");
  for (let i = 0; i < userIds.length; i += 5000) {
    const ids = userIds.slice(i, i + 5000).map((id) => id.toLowerCase());
    const users = await runtime.rosters.eligibleUsers(tx, eventId.toLowerCase(), ids).catch(() => {
      throw busy();
    });
    const requested = new Set(ids);
    for (const id of users) {
      if (!requested.has(id.toLowerCase())) throw busy();
      eligible.add(id.toLowerCase());
    }
  }
  return eligible;
}

export async function requireAnswers(
  runtime: SignupRuntime,
  tx: Transaction,
  eventId: string,
  userId: string,
) {
  const eligible = await verified(runtime, tx, eventId, [userId]);
  if (!eligible.has(userId.toLowerCase()))
    throw new AppError("conflict", "请先由参加者补齐本场最新的必填报名题，提交后重试", {
      registration_required: true,
    });
}
