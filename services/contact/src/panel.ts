import type { Db } from "@jiaoji/db";
import {
  CONTACT_AUDIENCES,
  ContactKind,
  type CONTACT_INTERNAL,
  type ContactCodeSetting,
  type ContactSection,
  type ContactSectionItem,
  type InternalApi,
} from "@jiaoji/schema";
import { and, asc, eq, gt, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { contactAccessLog, contactChannels as channels, contactQrCodes as codes } from "./db";
import { canRead, unavailable, type Reader } from "./panel-access";
import { readCodes, type Signature } from "./qr";
import type { ReadChecks } from "./read-check";
import { now } from "./scope";
import type { Sealer } from "./seal";

type Panel = Omit<ContactSection, "items">;
type Access = Awaited<ReturnType<ReadChecks["begin"]>>;
type ImageInput = Parameters<InternalApi<typeof CONTACT_INTERNAL>["contactImage"]>[0];

async function textRows(db: Db, owner: string, panel: Panel, at: Date) {
  const allowed = CONTACT_AUDIENCES.filter((audience) => canRead(panel, audience));
  const open = inArray(channels.audience, allowed);
  return db
    .select({
      id: channels.id,
      kind: channels.kind,
      label: sql<string | null>`case when ${open} then ${channels.label} end`,
      value: sql<Uint8Array | null>`case when ${open} then ${channels.valueCiphertext} end`.mapWith(
        channels.valueCiphertext,
      ),
    })
    .from(channels)
    .where(
      and(
        eq(channels.userId, owner),
        isNotNull(channels.valueCiphertext),
        panel.state === "self"
          ? undefined
          : inArray(channels.audience, ["public", "event", "connected"]),
        or(isNull(channels.expiresAt), gt(channels.expiresAt, at)),
      ),
    )
    .orderBy(asc(channels.id));
}

export async function textItems(
  db: Db,
  sealer: Sealer,
  ownerId: string,
  panel: Panel,
  at: Date,
): Promise<ContactSectionItem[]> {
  const items: ContactSectionItem[] = [];
  const log = [];
  for (const row of await textRows(db, ownerId, panel, at)) {
    const kind = ContactKind.safeParse(row.kind).data;
    if (!kind) continue;
    if (!row.value) {
      items.push({ kind });
      continue;
    }
    items.push({ kind, label: row.label ?? "", value: sealer.open(row.value) });
    if (panel.viewer_id && panel.viewer_id !== ownerId)
      log.push({ viewerId: panel.viewer_id, ownerId, channelId: row.id, context: "profile" });
  }
  if (log.length) await db.insert(contactAccessLog).values(log);
  return items;
}

// 本分钟和上分钟两段凭据可用，有效期在 60 到 120 秒之间。
// 不把账号、入场编号、图片版本或授权情况拼进地址。
function ticket(
  proof: Signature,
  reader: Reader,
  access: Access,
  item: ContactCodeSetting,
  age = 0,
) {
  const { panel, room, directory } = access;
  const minute = Math.floor(now(directory).getTime() / 60_000) - age;
  return proof.sign("contact-code-image", [
    minute,
    reader.viewer_id,
    reader.owner_id,
    reader.pub_no,
    reader.handle,
    reader.event_id,
    room?.eventId,
    room?.requesterAdmissionId,
    room?.targetAdmissionId,
    panel.state === "friend" ? panel.grant_id : null,
    item.kind,
    item.audience,
    item.revision,
  ]);
}

function codeItems(
  proof: Signature,
  reader: Reader,
  access: Access,
  codes: ContactCodeSetting[],
): ContactSectionItem[] {
  const items: ContactSectionItem[] = [];
  for (const item of codes) {
    if (canRead(access.panel, item.audience))
      items.push({ kind: item.kind, ticket: ticket(proof, reader, access, item) });
    else if (item.audience !== "owner") items.push({ kind: item.kind });
  }
  return items;
}

async function readImage(db: Db, proof: Signature, checks: ReadChecks, reader: ImageInput) {
  const { owner_id, viewer_id, kind } = reader;
  const { settings, version } = await readCodes(db, proof, owner_id);
  const item = settings.items.find((row) => row.kind === kind);
  if (!version || !item) throw unavailable();
  const access = await checks.begin(reader);
  if (
    !canRead(access.panel, item.audience) ||
    ![0, 1].some((age) => proof.valid(reader.ticket, ticket(proof, reader, access, item, age)))
  )
    throw unavailable();
  const [row] = await db
    .select({ bytes: codes[kind] })
    .from(codes)
    .where(and(eq(codes.userId, owner_id), sql`xmin::text = ${version}`));
  if (!row?.bytes) throw unavailable();
  if (owner_id !== viewer_id)
    await db.insert(contactAccessLog).values({
      viewerId: viewer_id,
      ownerId: owner_id,
      context: "profile_qr",
    });
  return { base64: Buffer.from(row.bytes).toString("base64"), revision: access.revision };
}

export function contactPanel(db: Db, proof: Signature, sealer: Sealer, checks: ReadChecks) {
  return {
    confirmRead: checks.confirmRead,
    async contactSection(reader: Reader) {
      const access = await checks.begin(reader);
      const { panel } = access;
      const { settings } = await readCodes(db, proof, reader.owner_id);
      const items = codeItems(proof, reader, access, settings.items);
      items.push(...(await textItems(db, sealer, reader.owner_id, panel, now(access.directory))));
      return { ...panel, items, ...(access.revision ? { revision: access.revision } : {}) };
    },
    contactImage: (reader: ImageInput) => readImage(db, proof, checks, reader),
  };
}
