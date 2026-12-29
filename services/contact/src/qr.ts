import { createHmac, timingSafeEqual } from "node:crypto";
import type { Db } from "@jiaoji/db";
import {
  ContactCodeAudience,
  type ContactCodeKind,
  type ContactCodeSetting,
  type ContactCodeSettings,
  type CONTACT_INTERNAL,
  type InternalApi,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, eq, isNull, sql } from "drizzle-orm";
import { contactQrCodes as codes } from "./db";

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

// 两张图同属一行。替换或调整任一项时，两项的旧设置回执和临时凭据一起作废。
// xmin 只参与服务端签名，同一毫秒写回相同图片也不能恢复此前的授权。
const metadata = {
  wechat: sql<boolean>`${codes.wechat} is not null`,
  social: sql<boolean>`${codes.social} is not null`,
  wechatAudience: codes.wechatAudience,
  socialAudience: codes.socialAudience,
  version: sql<string>`xmin::text`,
};

const audienceKey = (kind: ContactCodeKind) =>
  kind === "wechat" ? "wechatAudience" : "socialAudience";

export async function readCodes(db: Database, proof: Signature, userId: string, lock = false) {
  const query = db.select(metadata).from(codes).where(eq(codes.userId, userId));
  const [row] = await (lock ? query.for("update") : query);
  const items: ContactCodeSetting[] = [];
  for (const kind of ["wechat", "social"] as const) {
    if (!row?.[kind]) continue;
    const raw = row[audienceKey(kind)];
    const audience = ContactCodeAudience.safeParse(raw).data ?? "owner";
    const revision = proof.sign("contact-code-setting", [userId, kind, raw, row.version]);
    items.push({ kind, audience, legacy: raw === null, revision });
  }
  return {
    settings: { user_id: userId, items } satisfies ContactCodeSettings,
    version: row?.version,
  };
}

async function setAudience(db: Db, proof: Signature, change: Change) {
  const { user_id, kind, revision, audience } = change;
  return db.transaction(async (tx) => {
    const { settings } = await readCodes(tx, proof, user_id, true);
    const item = settings.items.find((row) => row.kind === kind);
    if (!item || !proof.valid(revision, item.revision))
      throw new AppError("conflict", "二维码有变化，请重新打开联系方式再设置。");
    await tx
      .update(codes)
      .set({ [audienceKey(kind)]: audience })
      .where(eq(codes.userId, user_id));
    return (await readCodes(tx, proof, user_id)).settings;
  });
}

export function qrCodes(db: Db, proof: Signature) {
  return {
    async qrStatus(userId: string) {
      const { settings } = await readCodes(db, proof, userId);
      const has = (kind: ContactCodeKind) => settings.items.some((item) => item.kind === kind);
      return { wechat: has("wechat"), social: has("social") };
    },
    async qrSettings({ user_id }: { user_id: string }) {
      return (await readCodes(db, proof, user_id)).settings;
    },
    setQrAudience: (change: Change) => setAudience(db, proof, change),
    async saveQr(
      userId: string,
      kind: ContactCodeKind,
      bytes: Uint8Array,
      audience?: ContactCodeAudience,
    ) {
      // 旧客户端替换过已经放开的图片时，也必须兑现“仅本人保存”。
      const values = { [kind]: bytes, [audienceKey(kind)]: audience ?? null };
      await db
        .insert(codes)
        .values({ userId, ...values })
        .onConflictDoUpdate({ target: codes.userId, set: values });
    },
    async removeQr(userId: string, kind: ContactCodeKind) {
      await db.transaction(async (tx) => {
        const ours = eq(codes.userId, userId);
        await tx
          .update(codes)
          .set({ [kind]: null, [audienceKey(kind)]: null })
          .where(ours);
        await tx.delete(codes).where(and(ours, isNull(codes.wechat), isNull(codes.social)));
      });
    },
  };
}
