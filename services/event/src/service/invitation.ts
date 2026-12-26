import { INVITE_CODE_ALPHABET, INVITE_CODE_LENGTH, InviteCode } from "@jiaoji/schema";
import { randomInt } from "node:crypto";
import type { Transaction } from "./types";
import { events } from "../db";
import { and, eq } from "drizzle-orm";
import { AppError } from "@jiaoji/server";
import type { Db } from "@jiaoji/db";

function newInviteCode() {
  return Array.from(
    { length: INVITE_CODE_LENGTH },
    () => INVITE_CODE_ALPHABET[randomInt(INVITE_CODE_ALPHABET.length)],
  ).join("");
}

export async function freeCode(tx: Transaction) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = newInviteCode();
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
