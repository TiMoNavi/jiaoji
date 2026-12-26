import { INVITE_CODE_ALPHABET, INVITE_CODE_LENGTH, InviteCode } from "@jiaoji/schema";
import { randomInt } from "node:crypto";
import type { Transaction } from "./types";
import { events, issuedInviteCodes } from "../db";
import { and, eq } from "drizzle-orm";
import { AppError } from "@jiaoji/server";
import type { Db } from "@jiaoji/db";

function newInviteCode() {
  return Array.from(
    { length: INVITE_CODE_LENGTH },
    () => INVITE_CODE_ALPHABET[randomInt(INVITE_CODE_ALPHABET.length)],
  ).join("");
}

export async function freeCode(tx: Transaction, previous?: string | null) {
  // 兼容升级后仍由旧版写入或手工导入的活动，换码时也保留原码。
  if (previous) {
    await tx
      .insert(issuedInviteCodes)
      .values({ code: previous.toUpperCase() })
      .onConflictDoNothing();
  }
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = newInviteCode();
    // 与发布、换码同一事务，占用失败重抽，发布失败一起回滚。
    const [reserved] = await tx
      .insert(issuedInviteCodes)
      .values({ code })
      .onConflictDoNothing()
      .returning();
    if (!reserved) continue;
    const [taken] = await tx
      .select({ id: events.id })
      .from(events)
      .where(eq(events.inviteCode, code));
    if (!taken) return code;
  }
  throw new AppError("unavailable", "未能生成邀请码，请重试");
}

export async function publishedByCode(tx: Db | Transaction, code: string, lock = false) {
  const parsed = InviteCode.safeParse(code.toUpperCase());
  if (!parsed.success) throw new AppError("not_found", "邀请码无效");
  const query = tx
    .select()
    .from(events)
    .where(and(eq(events.inviteCode, parsed.data), eq(events.status, "published")));
  const [row] = lock ? await query.for("update") : await query;
  if (!row) throw new AppError("not_found", "邀请码无效");
  return row;
}
