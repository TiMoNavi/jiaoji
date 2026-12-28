import { approvedPage } from "./photo-approval";
import { facts as factsTable, layouts, profileHeads, publications } from "../db";
import { toFact, type FactRow } from "../model";
import type { ProfileRuntime } from "./runtime";
import {
  ProfileData,
  getBlock,
  storySource,
  isStoryExtract,
  type Fact,
  type LayoutNode,
} from "@jiaoji/schema";
import { ownerOf } from "./page";
import { and, eq } from "drizzle-orm";
import { permissionHistory, releasedPermissions, releasedRevision } from "./published-facts";
import {
  currentPublication,
  publicationStatus,
  publicationName,
  snapshotName,
} from "./publication-status";
import { ensureSession, inInterview } from "./draft";
import { lensFor } from "./lens";
import { THEME } from "./layout";
import { projectPage, releasedData } from "./photo-view";

type Publication = typeof publications.$inferSelect;
type CurrentFacts = Map<string, FactRow>;
type History = Awaited<ReturnType<typeof permissionHistory>>;

function filteredPage(
  data: unknown,
  owner: ProfileData["owner"],
  current: CurrentFacts,
  history: History,
) {
  const page = ProfileData.parse({ ...(typeof data === "object" ? data : {}), owner });
  const facts = page.facts.flatMap((fact) => {
    const row = current.get(fact.id);
    if (!row || row.status === "withdrawn" || fact.status !== "confirmed") return [];
    if (row.rev === fact.rev && row.status !== "confirmed") return [];
    const value = releasedData(row.blockType, fact.data, row.data);
    if (!value) return [];
    const visible = {
      ...fact,
      data: value as Record<string, unknown>,
      ...releasedPermissions(row, fact, history.get(fact.id)),
    };
    if (
      visible.cardSummary &&
      !isStoryExtract(storySource(visible, visible.eventId ?? undefined), visible.cardSummary)
    )
      delete visible.cardSummary;
    return [visible];
  });
  return { ...page, facts };
}

function legacyItems(pub: Publication, current: CurrentFacts, history: History) {
  const items: Fact[] = [];
  for (const [id, rev] of Object.entries(pub.factRevs as Record<string, number>)) {
    const row = current.get(id);
    if (!row) continue;
    const changes = history.get(id) ?? [];
    const saved = changes.find((item) => item.rev === rev);
    const released = releasedRevision(row, rev, saved, changes);
    if (!released) continue;
    const fact = toFact({ ...row, ...released, rev, status: "confirmed" });
    if (getBlock(fact.block)?.item?.safeParse(fact.data).success) items.push(fact);
  }
  return items;
}

async function legacyPage(
  runtime: ProfileRuntime,
  pub: Publication,
  items: Fact[],
  owner: ProfileData["owner"],
) {
  const { db } = runtime;
  const [layout] = await db
    .select()
    .from(layouts)
    .where(
      and(
        eq(layouts.userId, pub.userId),
        eq(layouts.scope, "global"),
        eq(layouts.rev, pub.layoutRev),
      ),
    );
  const ids = new Set(items.map((f) => f.id));
  const session = await ensureSession(db, pub.userId);
  const { lens } = await lensFor(runtime, pub.userId, session);
  return ProfileData.parse({
    schemaVersion: 2,
    owner,
    scope: "global",
    lens: lens.lens,
    layout: {
      template: layout?.template ?? "manual",
      theme: layout?.theme ?? { ...THEME },
      blocks: ((layout?.tree as LayoutNode[]) ?? []).map((n) => ({
        ...n,
        factIds: n.factIds.filter((id) => ids.has(id)),
      })),
    },
    facts: items,
    meta: { publishedNo: pub.pubNo, updatedAt: pub.publishedAt.toISOString() },
  });
}

async function release(
  runtime: ProfileRuntime,
  pub: Publication,
  draftRev: number | null,
  name: string,
) {
  const { db, identity } = runtime;
  const user = await identity.card(pub.userId);
  if (!user || user.status !== "active") return null;
  const rows = await db.select().from(factsTable).where(eq(factsTable.userId, pub.userId));
  const current = new Map(
    rows.filter((row) => inInterview(row, runtime.selection)).map((row) => [row.id, row]),
  );
  const history = await permissionHistory(db, [pub.userId]);
  const custom = rows.some((row) => row.blockType === "gallery" && row.role === "none");
  const oldAvatar = !custom && user.avatarUpdatedAt && user.avatarUpdatedAt <= pub.publishedAt;
  const owner = ownerOf(
    { ...user, avatarUpdatedAt: oldAvatar ? user.avatarUpdatedAt : null },
    name,
  );
  const page = pub.pageData
    ? filteredPage(pub.pageData, owner, current, history)
    : await legacyPage(runtime, pub, legacyItems(pub, current, history), owner);
  // 核对账号和照片期间，发布可能撤回，权限也可能在新草稿版本收紧。
  const approved = await approvedPage(runtime, pub.userId, page);
  const status = await publicationStatus(db, pub.userId);
  if (status?.pubNo !== pub.pubNo || status.draftRev !== draftRev) return null;
  return projectPage(approved, { kind: "owner" });
}

/** 冻结的本人发布版。返回给具体读者时再次按读者身份裁剪。 */
export async function published(
  runtime: ProfileRuntime,
  userId: string,
  publicOnly = false,
): Promise<ProfileData | null> {
  const [row] = await runtime.db
    .select({
      publication: publications,
      draftRev: profileHeads.draftLayoutRev,
      name: snapshotName,
    })
    .from(profileHeads)
    .innerJoin(publications, currentPublication)
    .where(and(eq(profileHeads.userId, userId), eq(profileHeads.scope, "global")));
  if (!row || (publicOnly && !row.publication.publicPage)) return null;
  return release(runtime, row.publication, row.draftRev, publicationName(row.name));
}
