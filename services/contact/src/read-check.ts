import type { Db } from "@jiaoji/db";
import type { CONTACT_INTERNAL, InternalApi } from "@jiaoji/schema";
import { and, asc, eq, gt, isNull, or, sql } from "drizzle-orm";
import { contactChannels as channels, contactQrCodes as codes } from "./db";
import { panelAccess } from "./panel-access";
import type { Signature } from "./qr";
import { now, type Directory } from "./scope";

type Check = Parameters<InternalApi<typeof CONTACT_INTERNAL>["confirmRead"]>[0];
type Pair = Omit<Check, "revision" | "viewer_id"> & { viewer_id: string | null };
type Access = Awaited<ReturnType<typeof panelAccess>>;

/** 只取版本，不重复解密、回传图片或记访问日志。过期也是可见范围的变化。 */
async function versions(db: Db, ownerId: string, at: Date) {
  const version = sql<string>`xmin::text`;
  const [text, pictures] = await Promise.all([
    db
      .select({ id: channels.id, version })
      .from(channels)
      .where(
        and(
          eq(channels.userId, ownerId),
          or(isNull(channels.expiresAt), gt(channels.expiresAt, at)),
        ),
      )
      .orderBy(asc(channels.id)),
    db
      .select({ id: codes.id, kind: codes.kind, version })
      .from(codes)
      .where(eq(codes.userId, ownerId))
      .orderBy(asc(codes.kind), asc(codes.id)),
  ]);
  return [text, pictures];
}

async function snapshot(db: Db, proof: Signature, pair: Pair, access: Access) {
  const { panel, room, directory } = access;
  const at = now(directory);
  const rows = await versions(db, pair.owner_id, at);
  const minute = Math.floor(at.getTime() / 60_000);
  const fields = [
    pair.viewer_id,
    pair.owner_id,
    pair.handle,
    pair.event_id,
    panel.state,
    panel.grant_id,
    panel.supplemented,
    room?.eventId,
    room?.requesterAdmissionId,
    room?.targetAdmissionId,
    rows,
  ];
  return (age: number) => proof.sign("contact-read", [minute - age, ...fields]);
}

export function readChecks(db: Db, proof: Signature, directory?: Directory) {
  return {
    async begin(pair: Pair) {
      const access = await panelAccess(db, directory, pair);
      const revision = pair.viewer_id ? (await snapshot(db, proof, pair, access))(0) : undefined;
      return { ...access, ...(revision ? { revision } : {}) };
    },
    async confirmRead(input: Check) {
      const access = await panelAccess(db, directory, input);
      const latest = await snapshot(db, proof, input, access);
      return { valid: [0, 1].some((age) => proof.valid(input.revision, latest(age))) };
    },
  };
}

export type ReadChecks = ReturnType<typeof readChecks>;
