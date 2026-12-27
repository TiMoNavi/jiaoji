/**
 * contact 对外开放的接口（13 第 4 节）。联系方式的明文只给本人，或按受众给访问者；
 * 推荐只读积压数量和本人的推荐来源，不能读取联系渠道。
 */
import type { CONTACT_INTERNAL, InternalApi } from "@jiaoji/schema";
import { contactAccessLog, contactChannels, contactGrants, contactQrCodes } from "./db";
import { type Db } from "@jiaoji/db";
import type { ContactAudience, ContactInput, ContactKind } from "@jiaoji/schema";
import { createSealer, type Sealer } from "./seal";
import { and, asc, eq, gt, isNull, or, inArray } from "drizzle-orm";
import { exchangeQueries } from "./exchange";
import { canOpenIntroduction } from "./notifications";
import type { Directory } from "./scope";

export function createConnectionReader(db: Pick<Db, "select">) {
  return {
    /** 两人是否已经交换过联系方式 */
    async connected(a: string, b: string): Promise<boolean> {
      const [hit] = await db
        .select({ id: contactGrants.id })
        .from(contactGrants)
        .where(
          and(
            eq(contactGrants.status, "accepted"),
            isNull(contactGrants.revokedAt),
            or(
              and(eq(contactGrants.requesterId, a), eq(contactGrants.targetId, b)),
              and(eq(contactGrants.requesterId, b), eq(contactGrants.targetId, a)),
            ),
          ),
        )
        .limit(1);
      return Boolean(hit);
    },
  };
}

export type QrKind = "wechat" | "social";

function channelReader(db: Db, sealer: Sealer) {
  async function list(userId: string, allowed?: ContactAudience[]) {
    const rows = await db
      .select()
      .from(contactChannels)
      .where(
        and(
          eq(contactChannels.userId, userId),
          allowed ? inArray(contactChannels.audience, allowed) : undefined,
          allowed
            ? or(isNull(contactChannels.expiresAt), gt(contactChannels.expiresAt, new Date()))
            : undefined,
        ),
      )
      .orderBy(asc(contactChannels.id));
    return rows.flatMap((row) =>
      row.valueCiphertext
        ? [
            {
              id: row.id,
              kind: row.kind as ContactKind,
              label: row.label ?? "",
              value: sealer.open(row.valueCiphertext),
              audience: row.audience as ContactAudience,
            },
          ]
        : [],
    );
  }
  return list;
}

function channelWriter(db: Db, sealer: Sealer) {
  const values = (input: ContactInput) => ({
    kind: input.kind,
    label: input.label || null,
    valueCiphertext: sealer.seal(input.value),
    audience: input.audience,
  });
  return {
    async add(userId: string, input: ContactInput): Promise<string> {
      const [row] = await db
        .insert(contactChannels)
        .values({ userId, ...values(input) })
        .returning({ id: contactChannels.id });
      return row!.id;
    },
    async update(userId: string, id: string, input: ContactInput): Promise<boolean> {
      const rows = await db
        .update(contactChannels)
        .set(values(input))
        .where(and(eq(contactChannels.id, id), eq(contactChannels.userId, userId)))
        .returning({ id: contactChannels.id });
      return rows.length > 0;
    },
    async remove(userId: string, id: string) {
      await db
        .delete(contactChannels)
        .where(and(eq(contactChannels.id, id), eq(contactChannels.userId, userId)));
    },
  };
}

function qrCodes(db: Db) {
  const qrRow = async (userId: string) => {
    const [row] = await db
      .select({ wechat: contactQrCodes.wechat, social: contactQrCodes.social })
      .from(contactQrCodes)
      .where(eq(contactQrCodes.userId, userId));
    return row ?? null;
  };

  return {
    async qrStatus(userId: string) {
      const row = await qrRow(userId);
      return { wechat: Boolean(row?.wechat), social: Boolean(row?.social) };
    },
    async saveQr(userId: string, kind: QrKind, bytes: Uint8Array) {
      await db
        .insert(contactQrCodes)
        .values({ userId, [kind]: bytes })
        .onConflictDoUpdate({ target: contactQrCodes.userId, set: { [kind]: bytes } });
    },
    async removeQr(userId: string, kind: QrKind) {
      const row = await qrRow(userId);
      if (!row) return;
      const other = kind === "wechat" ? row.social : row.wechat;
      if (other) {
        await db
          .update(contactQrCodes)
          .set({ [kind]: null })
          .where(eq(contactQrCodes.userId, userId));
      } else {
        await db.delete(contactQrCodes).where(eq(contactQrCodes.userId, userId));
      }
    },
  };
}

export function createContactBook(db: Db, contactKey: string) {
  const sealer = createSealer(contactKey);
  const list = channelReader(db, sealer);
  return {
    list,
    ...channelWriter(db, sealer),
    /** 访问者按受众看得到的联系方式；看到别人的会留访问记录 */
    async visibleTo(viewerId: string | null, ownerId: string, sameEvent: boolean) {
      if (viewerId === ownerId) {
        const all = await list(ownerId);
        return all.map(({ kind, label, value }) => ({ kind, label, value }));
      }
      const allowed: ContactAudience[] = ["public"];
      if (viewerId && sameEvent) allowed.push("event");
      if (viewerId && (await createConnectionReader(db).connected(viewerId, ownerId)))
        allowed.push("connected");
      const visible: { kind: ContactKind; label: string; value: string }[] = [];
      for (const item of await list(ownerId, allowed)) {
        visible.push({ kind: item.kind, label: item.label, value: item.value });
        await db
          .insert(contactAccessLog)
          .values({ viewerId, ownerId, channelId: item.id, context: "profile" });
      }
      return visible;
    },
    ...qrCodes(db),
  };
}

/** 删掉一个人的联系方式、二维码、交换授权，以及别人访问这些联系方式的记录 */
export async function eraseContacts(db: Pick<Db, "delete">, userId: string) {
  await db
    .delete(contactAccessLog)
    .where(or(eq(contactAccessLog.ownerId, userId), eq(contactAccessLog.viewerId, userId)));
  await db
    .delete(contactGrants)
    .where(or(eq(contactGrants.requesterId, userId), eq(contactGrants.targetId, userId)));
  await db.delete(contactChannels).where(eq(contactChannels.userId, userId));
  await db.delete(contactQrCodes).where(eq(contactQrCodes.userId, userId));
}

function countIntroductions(db: Db): InternalApi<typeof CONTACT_INTERNAL>["introductions"] {
  return async ({ event_id }) => {
    const rows = await db
      .select({ status: contactGrants.status })
      .from(contactGrants)
      .where(and(eq(contactGrants.eventId, event_id), eq(contactGrants.via, "request")));
    return {
      sent: rows.length,
      accepted: rows.filter((row) => row.status === "accepted").length,
    };
  };
}

/** contact 的内部接口。联系方式单独部署时，只有那个进程能解密和读这些表 */
export function createContactApi(
  db: Db,
  contactKey: string,
  sources?: Directory,
): InternalApi<typeof CONTACT_INTERNAL> {
  const book = createContactBook(db, contactKey);
  const connections = createConnectionReader(db);
  return {
    ...exchangeQueries(db, sources),
    notificationTarget: async (input) => ({
      available: sources ? await canOpenIntroduction(db, sources, input) : false,
    }),
    connected: async ({ a, b }) => ({ connected: await connections.connected(a, b) }),
    introductions: countIntroductions(db),
    list: async ({ user_id }) => ({ items: await book.list(user_id) }),
    add: async ({ user_id, input }) => ({ id: await book.add(user_id, input) }),
    update: async ({ user_id, id, input }) => ({ found: await book.update(user_id, id, input) }),
    async remove({ user_id, id }) {
      await book.remove(user_id, id);
      return {};
    },
    visibleTo: async ({ viewer_id, owner_id, same_event }) => ({
      items: await book.visibleTo(viewer_id, owner_id, same_event),
    }),
    qrStatus: ({ user_id }) => book.qrStatus(user_id),
    async saveQr({ user_id, kind, base64 }) {
      await book.saveQr(user_id, kind, Buffer.from(base64, "base64"));
      return {};
    },
    async removeQr({ user_id, kind }) {
      await book.removeQr(user_id, kind);
      return {};
    },
  };
}
