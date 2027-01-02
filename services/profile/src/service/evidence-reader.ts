import type { Db } from "@jiaoji/db";
import type { PublishedFact } from "@jiaoji/server";
import { FactRole, ProfileOwner, getBlock, isDraftSource, type LayoutNode } from "@jiaoji/schema";
import { and, eq, inArray } from "drizzle-orm";
import { facts, layouts, profileHeads, publications } from "../db";
import { containsContact, type FactRow } from "../model";
import { permissionHistory, releasedRevision } from "./published-facts";
import { currentPublication, snapshotName } from "./publication-status";

type Reader = Pick<Db, "select">;
type History = Awaited<ReturnType<typeof permissionHistory>>;

function visibleName(value: unknown) {
  const name = ProfileOwner.shape.displayName.safeParse(value);
  if (
    !name.success ||
    !isDraftSource(name.data) ||
    containsContact(name.data) ||
    /[\r\n]/u.test(name.data)
  )
    return;
  return name.data.trim();
}

export async function releasedHeads(db: Reader, ids: string[]) {
  if (!ids.length) return new Map<string, Head>();
  const rows = await db
    .select({
      id: publications.userId,
      name: snapshotName,
      pubNo: publications.pubNo,
      draftRev: profileHeads.draftLayoutRev,
      revisions: publications.factRevs,
      blocks: layouts.tree,
    })
    .from(profileHeads)
    .innerJoin(publications, currentPublication)
    .leftJoin(
      layouts,
      and(
        eq(layouts.userId, publications.userId),
        eq(layouts.scope, publications.scope),
        eq(layouts.rev, publications.layoutRev),
      ),
    )
    .where(and(inArray(profileHeads.userId, ids), eq(profileHeads.scope, "global")));
  const heads = new Map<string, Head>();
  for (const row of rows) {
    const blocks = (row.blocks as LayoutNode[] | null) ?? [];
    const shown = blocks.filter((node) => !node.hidden).flatMap((node) => node.factIds);
    heads.set(row.id, {
      displayName: visibleName(row.name),
      pubNo: row.pubNo,
      draftRev: row.draftRev,
      revisions: row.revisions as Record<string, number>,
      shown: new Set(shown),
    });
  }
  return heads;
}

type Head = {
  displayName?: string;
  pubNo: number;
  draftRev: number | null;
  revisions: Record<string, number>;
  shown: Set<string>;
};

function releasedFact(row: FactRow, head: Head, history: History) {
  const rev = head.revisions[row.id];
  if (!rev || !head.shown.has(row.id)) return null;
  if (row.role === "seek" || row.blockType === "seeking" || row.blockType === "contact")
    return null;
  const changes = history.get(row.id) ?? [];
  const saved = changes.find((record) => record.rev === rev);
  const released = releasedRevision(row, rev, saved, changes);
  if (!released || containsContact(released.text) || containsContact(released.data)) return null;
  const data = getBlock(row.blockType)?.item?.safeParse(released.data);
  const role = FactRole.safeParse(row.role);
  if (!data?.success || !role.success) return null;
  return {
    id: row.id,
    role: role.data,
    block: row.blockType,
    text: released.text,
    data: data.data,
    policy: {
      audience: released.audience,
      aiUse: released.aiUse,
      eventId: row.eventId,
      status: "confirmed" as const,
    },
  };
}

type Person = Pick<Head, "pubNo" | "draftRev" | "displayName"> & { facts: PublishedFact[] };

export async function releasedPeople(db: Reader, ids: string[]) {
  const out = new Map<string, Person>();
  const heads = await releasedHeads(db, ids);
  const owners = [...heads.keys()];
  if (!owners.length) return out;
  const rows = await db.select().from(facts).where(inArray(facts.userId, owners));
  const history = await permissionHistory(db, owners);
  for (const [id, head] of heads)
    out.set(id, {
      displayName: head.displayName,
      pubNo: head.pubNo,
      draftRev: head.draftRev,
      facts: [],
    });
  for (const row of rows) {
    const head = heads.get(row.userId);
    if (!head) continue;
    const item = releasedFact(row, head, history);
    if (item) out.get(row.userId)!.facts.push(item);
  }
  return out;
}
