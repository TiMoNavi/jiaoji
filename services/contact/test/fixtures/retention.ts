import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import type { createTestDb } from "@jiaoji/db/testing";
import { eq } from "drizzle-orm";
import { contactGrants } from "../../src/db";
import { campus } from "./campus";

export const ended = Date.parse("2033-05-04T12:00:00.000Z");
export const cutoff = ended + 30 * 24 * 60 * 60 * 1000;

async function exchanges({
  alice,
  bob,
  charlie,
  event,
  proofs,
  call,
  submit,
  decide,
  book,
}: ReturnType<typeof campus>) {
  const recommendation_id = randomUUID();
  const pair = { user_id: alice, event_id: event };
  proofs.set(recommendation_id, { ...pair, recommendation_id, target_id: bob });
  const grant_id = await submit(alice, bob, event, { recommendation_id, request_id: randomUUID() });
  await call(alice, "requests/" + grant_id, "PATCH", {
    action: "append",
    message: "也想对照一下纸桥宽度。",
  });
  await decide(grant_id, bob);
  const ignored = await submit(alice, charlie);
  await decide(ignored, charlie, "ignored");
  await book.add(bob, {
    kind: "email",
    label: "纸桥",
    value: "builder@example.test",
    audience: "connected",
  });
  return { grant_id, ignored, pair, recommendation_id };
}

export async function paperBridge(db: Db) {
  const room = campus(db);
  const { event, published, api } = room;
  const time = new Date(ended - 1_000);
  const clock = () => time;
  Object.assign(room.services, { clock });
  published.get(event)!.ends_at = new Date(ended).toISOString();
  const { grant_id, ignored, pair, recommendation_id } = await exchanges(room);
  const accepted = () => api.introductionSource({ ...pair, grant_id });
  const notice = () =>
    api.notificationTarget({
      ...pair,
      kind: "introduction_result",
      target_id: grant_id,
      version: ended - 1_000,
    });
  const stats = () => api.introductions({ event_id: event });
  const grants = () => db.select().from(contactGrants).where(eq(contactGrants.eventId, event));
  const runtime = { db, events: room.services.events, clock };
  return {
    ...room,
    runtime,
    time,
    grant_id,
    recommendation_id,
    ignored,
    accepted,
    notice,
    stats,
    grants,
  };
}

export async function revokedExamples(
  db: Db,
  { submit, alice, bob, charlie, event }: Awaited<ReturnType<typeof paperBridge>>,
) {
  await submit(bob, charlie);
  await db.insert(contactGrants).values([
    {
      requesterId: alice,
      targetId: randomUUID(),
      via: "request",
      status: "revoked",
      eventId: event,
    },
    {
      requesterId: bob,
      targetId: randomUUID(),
      via: "request",
      status: "accepted",
      revokedAt: new Date(),
      eventId: event,
    },
  ]);
}

/** 旧表与升级后列一致。在内存库中复制 0001 已有的四个约束或索引，不预先建 0002 的索引。 */
export async function priorSchema(pg: Awaited<ReturnType<typeof createTestDb>>["pg"]) {
  await pg.exec(`CREATE SCHEMA contact_previous;
    CREATE TABLE contact_previous.contact_grants
      (LIKE contact.contact_grants INCLUDING DEFAULTS INCLUDING CONSTRAINTS)`);
  const indexes = await pg.query<{ indexdef: string }>(`SELECT indexdef FROM pg_indexes
    WHERE schemaname = 'contact' AND tablename = 'contact_grants' AND indexname IN
    ('contact_grants_pkey','one_active_grant','contact_request_replay','contact_pending_targets')`);
  if (indexes.rows.length !== 4) throw Error("未能复原旧版介绍授权索引");
  for (const { indexdef } of indexes.rows)
    await pg.exec(indexdef.replaceAll("contact.contact_grants", "contact_previous.contact_grants"));
}
