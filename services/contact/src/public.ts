/**
 * contact 对外开放的接口（13 第 4 节）。联系方式的明文只给本人，或按受众给访问者；
 * 推荐只读积压数量和本人的推荐来源，不能读取联系渠道。
 */
import type { CONTACT_INTERNAL, InternalApi } from "@jiaoji/schema";
import { contactAccessLog, contactChannels, contactGrants, contactQrCodes } from "./db";
import { type Db } from "@jiaoji/db";
import type { ContactAudience, ContactInput, ContactKind } from "@jiaoji/schema";
import { createSealer, type Sealer } from "./seal";
import { and, asc, eq, isNull, or } from "drizzle-orm";
import { exchangeQueries } from "./exchange";
import { archiveGrants, introductionCounts } from "./retention";
import { canOpenIntroduction } from "./notifications";
import { now, type Directory } from "./scope";
import { readChecks, type ReadChecks } from "./read-check";
import { contactPanel, textItems } from "./panel";
import { qrCodes, signatures } from "./qr";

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

export type { ContactCodeKind as QrKind } from "@jiaoji/schema";

function channelReader(db: Db, sealer: Sealer) {
  async function list(userId: string) {
    const rows = await db
      .select()
      .from(contactChannels)
      .where(eq(contactChannels.userId, userId))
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

function summaryReader(db: Db, sealer: Sealer, checks: ReadChecks) {
  return async function summary(viewerId: string | null, ownerId: string, sameEvent: boolean) {
    if (!viewerId) return { items: [] };
    const { panel, directory, revision } = await checks.begin({
      viewer_id: viewerId,
      owner_id: ownerId,
    });
    if (!sameEvent) delete panel.event_id;
    const visible = await textItems(db, sealer, ownerId, panel, now(directory));
    const items = visible.flatMap((item) => ("value" in item ? [item] : []));
    return { items, ...(items.length ? { revision } : {}) };
  };
}

export function createContactBook(db: Db, contactKey: string, directory?: Directory) {
  const sealer = createSealer(contactKey);
  const list = channelReader(db, sealer);
  const proof = signatures(contactKey);
  const checks = readChecks(db, proof, directory);
  const summary = summaryReader(db, sealer, checks);
  return {
    list,
    summary,
    ...channelWriter(db, sealer),
    /** 旧摘要只取获准的文字，不传图片、占位或授权编号。 */
    async visibleTo(viewerId: string | null, ownerId: string, sameEvent: boolean) {
      return (await summary(viewerId, ownerId, sameEvent)).items;
    },
    ...qrCodes(db, proof, sealer),
    ...contactPanel(db, proof, sealer, checks),
  };
}

/** 删掉一个人的联系方式、二维码、交换授权，以及别人访问这些联系方式的记录 */
export async function eraseContacts(db: Pick<Db, "transaction">, userId: string) {
  await db.transaction(async (tx) => {
    await archiveGrants(tx, { userId });
    await tx
      .delete(contactAccessLog)
      .where(or(eq(contactAccessLog.ownerId, userId), eq(contactAccessLog.viewerId, userId)));
    await tx.delete(contactChannels).where(eq(contactChannels.userId, userId));
    await tx.delete(contactQrCodes).where(eq(contactQrCodes.userId, userId));
  });
}

/** contact 的内部接口。联系方式单独部署时，只有那个进程能解密和读这些表 */
export function createContactApi(
  db: Db,
  contactKey: string,
  sources?: Directory,
): InternalApi<typeof CONTACT_INTERNAL> {
  const book = createContactBook(db, contactKey, sources);
  const connections = createConnectionReader(db);
  return {
    ...exchangeQueries(db, sources),
    notificationTarget: async (input) => ({
      available: sources ? await canOpenIntroduction(db, sources, input) : false,
    }),
    connected: async ({ a, b }) => ({ connected: await connections.connected(a, b) }),
    introductions: ({ event_id }) => introductionCounts(db, event_id),
    list: async ({ user_id }) => ({ items: await book.list(user_id) }),
    add: async ({ user_id, input }) => ({ id: await book.add(user_id, input) }),
    update: async ({ user_id, id, input }) => ({ found: await book.update(user_id, id, input) }),
    async remove({ user_id, id }) {
      await book.remove(user_id, id);
      return {};
    },
    visibleTo: ({ viewer_id, owner_id, same_event }) =>
      book.summary(viewer_id, owner_id, same_event),
    confirmRead: book.confirmRead,
    contactSection: book.contactSection,
    contactImage: book.contactImage,
    qrSettings: book.qrSettings,
    setQrAudience: book.setQrAudience,
    qrStatus: ({ user_id }) => book.qrStatus(user_id),
    async saveQr({ user_id, kind, base64, audience }) {
      await book.saveQr(user_id, kind, Buffer.from(base64, "base64"), audience);
      return {};
    },
    async removeQr({ user_id, kind }) {
      await book.removeQr(user_id, kind);
      return {};
    },
  };
}
