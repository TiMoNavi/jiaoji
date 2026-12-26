import type { RosterRuntime } from "./runtime";
import { entryOf, manager, record } from "./access";
import { entries, rosters } from "../db";
import { and, eq } from "drizzle-orm";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { AppError } from "@jiaoji/server";
import { grant } from "./grant";

/** 给还没认领的人发核验码或链接令牌；旧的作废，明文只返回这一次 */
export async function credentials(
  runtime: RosterRuntime,
  userId: string,
  eventId: string,
  kind: "code" | "link",
) {
  const { db } = runtime;

  await manager(runtime, userId, eventId);
  const rows = await db
    .select()
    .from(entries)
    .where(and(eq(entries.eventId, eventId), eq(entries.status, "unclaimed")));
  const items = [];
  for (const row of rows) {
    const secret = kind === "code" ? newCode() : randomBytes(18).toString("base64url");
    await db
      .update(entries)
      .set(kind === "code" ? { codeDigest: sha(secret) } : { linkDigest: sha(secret) })
      .where(eq(entries.id, row.id));
    items.push({
      name: String(row.prefill.name ?? ""),
      student_id: row.studentId,
      secret,
    });
  }
  await record(runtime, eventId, userId, `credentials:${kind}`);
  return { items };
}

/** 只凭学号的认领等主办方点头。通过了也只给嘉宾身份，不给工作人员和评委 */
export async function approve(
  runtime: RosterRuntime,
  userId: string,
  eventId: string,
  entryId: string,
) {
  await manager(runtime, userId, eventId);
  const entry = await entryOf(runtime, eventId, entryId);
  if (entry.status !== "awaiting" || !entry.claimedBy) {
    throw new AppError("conflict", "这一行没有在等确认");
  }
  const duties = entry.duties.filter((duty): duty is "guest" => duty === "guest");
  await grant(runtime, entry, entry.claimedBy, duties);
}

export async function reject(
  runtime: RosterRuntime,
  userId: string,
  eventId: string,
  entryId: string,
) {
  const { db } = runtime;

  await manager(runtime, userId, eventId);
  const entry = await entryOf(runtime, eventId, entryId);
  if (entry.status !== "awaiting") throw new AppError("conflict", "这一行没有在等确认");
  await db
    .update(entries)
    .set({ status: "unclaimed", claimedBy: null, claimedAt: null })
    .where(eq(entries.id, entryId));
}

export async function destroy(runtime: RosterRuntime, userId: string, eventId: string) {
  const { db } = runtime;

  await manager(runtime, userId, eventId);
  await db.delete(entries).where(eq(entries.eventId, eventId));
  await db.delete(rosters).where(eq(rosters.eventId, eventId));
  await record(runtime, eventId, userId, "delete");
}

export const sha = (value: string) => createHash("sha256").update(value).digest("hex");

/** 去掉 0、O、1、I、L 这些容易抄错的 */
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

const newCode = () =>
  Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
