import type { RosterRuntime } from "./runtime";
import { claimedBy, entryOf, manager, settings } from "./access";
import { entries, rosters } from "../db";
import { and, eq } from "drizzle-orm";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { AppError } from "@jiaoji/server";
import { queueClaim, rosterTransaction } from "./locking";
import { changeRoster, checkPurpose } from "./settings";
import { assertAvailable } from "./reservations";
import { grant, prepareGrant, checkApplicant } from "./grant";

/** 给还没认领的人发核验码或链接令牌。新凭据和作废旧凭据一起提交。 */
export async function credentials(
  runtime: RosterRuntime,
  userId: string,
  eventId: string,
  kind: "code" | "link",
) {
  await manager(runtime, userId, eventId);
  return changeRoster(runtime, { userId, eventId, action: "credentials:" + kind }, async (tx) => {
    const rows = await tx
      .select()
      .from(entries)
      .where(and(eq(entries.eventId, eventId), eq(entries.status, "unclaimed")));
    const items = [];
    for (const row of rows) {
      const secret = kind === "code" ? newCode() : randomBytes(18).toString("base64url");
      await tx
        .update(entries)
        .set(kind === "code" ? { codeDigest: sha(secret) } : { linkDigest: sha(secret) })
        .where(eq(entries.id, row.id));
      items.push({ name: String(row.prefill.name ?? ""), student_id: row.studentId, secret });
    }
    return { items };
  });
}

/** 仅凭学号须人工核对。初次核验即使直通也只能带嘉宾职责。 */
export async function approve(
  runtime: RosterRuntime,
  userId: string,
  eventId: string,
  entryId: string,
) {
  await manager(runtime, userId, eventId);
  const entry = await entryOf(runtime, eventId, entryId);
  const claimant = entry.claimedBy;
  if (entry.status !== "awaiting" || !claimant)
    throw new AppError("conflict", "这一行没有在等确认");
  await queueClaim(runtime, eventId, claimant, async () => {
    const { event } = await runtime.events.brief({ event_id: eventId });
    if (!event) throw new AppError("not_found", "活动不存在");
    const state = await checkApplicant(runtime, event, claimant);
    const claim = await rosterTransaction(runtime, eventId, async (tx) => {
      const config = await settings(tx, eventId);
      if (!config?.methods.includes("student"))
        throw new AppError("conflict", "本场已关闭学号核验，请刷新名单");
      checkPurpose(event, config.admits);
      const current = await claimedBy(tx, eventId, claimant);
      if (
        current?.id !== entry.id ||
        current.status !== "awaiting" ||
        current.claimedAt?.getTime() !== entry.claimedAt?.getTime()
      )
        throw new AppError("conflict", "这行名单已变动，请刷新后重试");
      const duties = current.duties.filter((duty): duty is "guest" => duty === "guest");
      return prepareGrant(tx, {
        entry: current,
        userId: claimant,
        now: runtime.clock(),
        state,
        duties,
        admits: config.admits,
      });
    });
    await grant(runtime, state, claim);
  });
}

export async function reject(
  runtime: RosterRuntime,
  userId: string,
  eventId: string,
  entryId: string,
) {
  await manager(runtime, userId, eventId);
  await rosterTransaction(runtime, eventId, async (tx) => {
    await assertAvailable(tx, eventId, runtime.clock(), { entryId });
    const [rejected] = await tx
      .update(entries)
      .set({ status: "unclaimed", claimedBy: null, claimedAt: null })
      .where(
        and(eq(entries.eventId, eventId), eq(entries.id, entryId), eq(entries.status, "awaiting")),
      )
      .returning({ id: entries.id });
    if (!rejected) throw new AppError("conflict", "这一行没有在等确认");
  });
}

export async function destroy(runtime: RosterRuntime, userId: string, eventId: string) {
  await manager(runtime, userId, eventId);
  await changeRoster(runtime, { userId, eventId, action: "delete" }, async (tx) => {
    await tx.delete(entries).where(eq(entries.eventId, eventId));
    await tx.delete(rosters).where(eq(rosters.eventId, eventId));
  });
}

export const sha = (value: string) => createHash("sha256").update(value).digest("hex");

/** 去掉 0、O、1、I、L 这些容易抄错的 */
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

const newCode = () =>
  Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
