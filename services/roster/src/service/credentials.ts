import type { RosterRuntime } from "./runtime";
import { manager } from "./access";
import { recordRosterChange } from "./changes";
import { entries, rosters, registrationClearances } from "../db";
import { and, eq } from "drizzle-orm";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { changeRoster } from "./settings";

/** 给还没认领的人发核验码或链接令牌。新凭据和作废旧凭据一起提交。 */
export async function credentials(
  runtime: RosterRuntime,
  userId: string,
  eventId: string,
  kind: "code" | "link",
) {
  await manager(runtime, userId, eventId);
  return changeRoster(runtime, { userId, eventId, action: "credentials:" + kind }, async (tx) => {
    await tx
      .delete(registrationClearances)
      .where(
        and(
          eq(registrationClearances.eventId, eventId),
          eq(registrationClearances.method, kind === "code" ? "student_code" : "link"),
        ),
      );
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

export async function destroy(runtime: RosterRuntime, userId: string, eventId: string) {
  await manager(runtime, userId, eventId);
  await changeRoster(runtime, { userId, eventId, action: "delete" }, async (tx) => {
    await tx.delete(entries).where(eq(entries.eventId, eventId));
    const [removed] = await tx
      .delete(rosters)
      .where(eq(rosters.eventId, eventId))
      .returning({ id: rosters.eventId });
    if (removed) await recordRosterChange(tx, eventId);
  });
}

export const sha = (value: string) => createHash("sha256").update(value).digest("hex");

/** 去掉 0、O、1、I、L 这些容易抄错的 */
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

const newCode = () =>
  Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
