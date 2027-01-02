import { createHmac, timingSafeEqual } from "node:crypto";
import type { Db } from "@jiaoji/db";
import {
  ContactCodeAudience,
  type ContactCodeKind,
  type ContactCodeSetting,
  type ContactCodeSettings,
  CONTACT_CODE_KINDS,
  CONTACT_INTERNAL,
  type InternalApi,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, eq, sql } from "drizzle-orm";
import { contactQrCodes as codes } from "./db";
import type { Sealer } from "./seal";

type Change = Parameters<InternalApi<typeof CONTACT_INTERNAL>["setQrAudience"]>[0];
type Database = Pick<Db, "select">;
export type Signature = ReturnType<typeof signatures>;

export function signatures(key: string) {
  const sign = (purpose: string, fields: unknown[]) =>
    createHmac("sha256", key)
      .update(JSON.stringify([purpose, ...fields]))
      .digest("base64url");
  const valid = (actual: string, expected: string) => {
    const a = Buffer.from(actual);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  };
  return { sign, valid };
}

// 面板只取每一项的版本和可见范围。同一毫秒内用相同字节替换图片也会改变行版本。
const metadata = {
  id: codes.id,
  kind: codes.kind,
  audience: codes.audience,
  encrypted: codes.encrypted,
  version: sql<string>`xmin::text`,
};
type Code = Pick<typeof codes.$inferSelect, "id" | "kind" | "audience" | "encrypted"> & {
  version: string;
};

function selection(userId: string, kind: ContactCodeKind) {
  return and(eq(codes.userId, userId), eq(codes.kind, kind));
}

function revision(proof: Signature, userId: string, row: Code) {
  return proof.sign("contact-code-setting", [
    userId,
    row.kind,
    row.id,
    row.audience,
    row.encrypted,
    row.version,
  ]);
}

export async function readCodes(
  db: Database,
  proof: Signature,
  userId: string,
): Promise<ContactCodeSettings> {
  const rows = await db.select(metadata).from(codes).where(eq(codes.userId, userId));
  const saved = new Map(rows.map((row) => [row.kind, row]));
  const items: ContactCodeSetting[] = [];
  for (const { kind } of CONTACT_CODE_KINDS) {
    const row = saved.get(kind);
    if (!row) continue;
    const audience = row.encrypted ? ContactCodeAudience.safeParse(row.audience).data : undefined;
    items.push({
      kind,
      audience: audience ?? "owner",
      legacy: row.audience === null,
      revision: revision(proof, userId, row),
    });
  }
  return { user_id: userId, items };
}

export async function openCode(
  db: Database,
  proof: Signature,
  sealer: Sealer,
  userId: string,
  item: ContactCodeSetting,
) {
  const [row] = await db
    .select({ ...metadata, bytes: codes.bytes })
    .from(codes)
    .where(selection(userId, item.kind));
  if (!row || !proof.valid(item.revision, revision(proof, userId, row)))
    throw new AppError("not_found", "二维码有变化，请重新打开主页。");
  if (!row.encrypted && row.audience === null && item.audience === "owner") return row.bytes;
  try {
    return sealer.openCode(userId, item.kind, row.bytes);
  } catch {
    throw new AppError("unavailable", "二维码暂时无法读取，请稍后重试或联系本人重新上传。");
  }
}

async function setAudience(db: Db, proof: Signature, sealer: Sealer, change: Change) {
  const { user_id, kind, audience } = change;
  const target = selection(user_id, kind);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ ...metadata, bytes: codes.bytes })
      .from(codes)
      .where(target)
      .for("update");
    if (!row || !proof.valid(change.revision, revision(proof, user_id, row)))
      throw new AppError("conflict", "二维码有变化，请重新打开联系方式再设置。");
    // 旧图首次确认受众时，转密文和修改可见范围必须一起生效。
    await tx
      .update(codes)
      .set({
        audience,
        ...(row.encrypted
          ? {}
          : { bytes: sealer.sealCode(user_id, kind, row.bytes), encrypted: true }),
      })
      .where(target);
    return readCodes(tx, proof, user_id);
  });
}

export function qrCodes(db: Db, proof: Signature, sealer: Sealer) {
  return {
    async qrStatus(userId: string) {
      const { items } = await readCodes(db, proof, userId);
      const saved = new Set(items.map((item) => item.kind));
      const status = Object.fromEntries(
        CONTACT_CODE_KINDS.map(({ kind }) => [kind, saved.has(kind)]),
      );
      return CONTACT_INTERNAL.qrStatus.output.parse(status);
    },
    qrSettings: ({ user_id }: { user_id: string }) => readCodes(db, proof, user_id),
    setQrAudience: (change: Change) => setAudience(db, proof, sealer, change),
    async saveQr(
      userId: string,
      kind: ContactCodeKind,
      bytes: Uint8Array,
      audience?: ContactCodeAudience,
    ) {
      if (!bytes.length || bytes.length > 1024 ** 2)
        throw new AppError("validation_failed", "请选一张 1 MB 以内的二维码图片。");
      // 旧客户端替换过已经放开的图片时，也必须兑现“仅本人保存”。
      const values = {
        bytes: sealer.sealCode(userId, kind, bytes),
        encrypted: true,
        audience: audience ?? null,
      };
      await db
        .insert(codes)
        .values({ userId, kind, ...values })
        .onConflictDoUpdate({ target: [codes.userId, codes.kind], set: values });
    },
    async removeQr(userId: string, kind: ContactCodeKind) {
      await db.delete(codes).where(selection(userId, kind));
    },
  };
}
