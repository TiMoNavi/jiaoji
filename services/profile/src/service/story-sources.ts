import { and, eq, inArray } from "drizzle-orm";
import { usableFor } from "@jiaoji/policy";
import type { Db } from "@jiaoji/db";
import { AppError } from "@jiaoji/server";
import {
  getBlock,
  storySource,
  isStoryExtract,
  ProfileData,
  type PROFILE_INTERNAL,
  type ConfirmedSummary,
  type InternalApi,
  type LayoutNode,
  type ProfileFact,
} from "@jiaoji/schema";
import { facts, layouts, profileHeads } from "../db";
import { containsContact, metaOf, toFact } from "../model";
import { verifiedEvent } from "./event";
import type { MatchAccess } from "./match-reader";

type Input = Parameters<InternalApi<typeof PROFILE_INTERNAL>["storySources"]>[0];

function outdated(): never {
  throw new AppError("version_conflict", "经历或可见范围有变化，请刷新草稿后重新核对短句");
}

async function owner(access: MatchAccess, input: Input) {
  if (!access.identity) throw new AppError("unavailable", "暂时无法核对本人，请稍后重试");
  const id = input.user_id.toLowerCase();
  const result = await access.identity.cards({ ids: [id] });
  if (!result.cards.some((card) => card.id === id && card.status === "active"))
    throw new AppError("forbidden", "当前账号不可用，请重新登录");
  if (!input.event_id) return;
  const event = await verifiedEvent(access.signups, id, input.event_id);
  if (!event || event.ended) throw new AppError("forbidden", "请从仍在参加的活动重新打开画像");
  return event;
}

async function currentRows(db: Db, { user_id, draft_version, fact_ids }: Input) {
  // 同一条查询同时核对当前版本、栏目位置及本人点名的经历，不能先看旧内容再配上新版本号。
  return db
    .select({ row: facts, tree: layouts.tree })
    .from(profileHeads)
    .innerJoin(
      layouts,
      and(
        eq(layouts.userId, profileHeads.userId),
        eq(layouts.scope, profileHeads.scope),
        eq(layouts.rev, profileHeads.draftLayoutRev),
      ),
    )
    .innerJoin(facts, eq(facts.userId, profileHeads.userId))
    .where(
      and(
        eq(profileHeads.userId, user_id),
        eq(profileHeads.scope, "global"),
        eq(profileHeads.draftLayoutRev, draft_version),
        eq(facts.status, "confirmed"),
        eq(facts.role, "evidence"),
        inArray(facts.blockType, ["experience", "projects", "featured"]),
        inArray(facts.id, fact_ids),
      ),
    );
}

function checkedText(item: ProfileFact, blocks: LayoutNode[], eventId?: string) {
  if (!blocks.some((n) => !n.hidden && n.type === item.block && n.factIds.includes(item.id)))
    outdated();
  if (!usableFor("build", item, { matchConsent: false }) || containsContact(item.data)) outdated();
  if (!getBlock(item.block)?.item?.safeParse(item.data).success) outdated();
  const text = storySource(item, eventId);
  if (!text || containsContact(text)) outdated();
  return text;
}

export async function storySources(db: Db, access: MatchAccess, input: Input) {
  const event = await owner(access, input);
  const rows = await currentRows(db, input);
  if (event) {
    const latest = await verifiedEvent(access.signups, input.user_id, event.id);
    if (!latest || latest.ended || latest.admission_id !== event.admission_id) outdated();
  }
  const items = input.fact_ids.map((fact_id) => {
    const found = rows.find(({ row }) => row.id === fact_id);
    if (!found || found.row.userId !== input.user_id.toLowerCase()) outdated();
    const { row, tree } = found;
    if (row.eventId && (!event || metaOf(row).admissionId !== event.admission_id)) outdated();
    const text = checkedText(toFact(row), tree as LayoutNode[], event?.id);
    return { fact_id, rev: row.rev, text };
  });
  return { draft_version: input.draft_version, items };
}

export function withSummaries(
  page: ProfileData,
  choices: ConfirmedSummary[],
  version?: number,
  eventId?: string,
) {
  if (!choices.length) return page;
  if (version === undefined || version !== page.meta.draftVersion) outdated();
  const accepted = new Map<string, string>();
  for (const { fact_id, rev, text } of choices) {
    const fact = page.facts.find((f) => f.id === fact_id);
    if (!fact || fact.rev !== rev || accepted.has(fact_id)) outdated();
    const source = checkedText(fact, page.layout.blocks, eventId);
    if (!isStoryExtract(source, text))
      throw new AppError("validation_failed", "短句需要保留经历原意，请重新核对或使用原文");
    accepted.set(fact_id, text);
  }
  const facts = page.facts.map((fact) => {
    const cardSummary = accepted.get(fact.id);
    return cardSummary ? { ...fact, cardSummary } : fact;
  });
  return { ...page, facts };
}

export function sameSummaries(data: unknown, choices: ConfirmedSummary[]) {
  if (!data) return choices.length === 0;
  const page = ProfileData.safeParse(data);
  if (!page.success) return false;
  const saved = page.data.facts.filter((fact) => fact.cardSummary);
  return (
    saved.length === choices.length &&
    saved.every(({ id, rev, cardSummary }) =>
      choices.some((item) => item.fact_id === id && item.rev === rev && item.text === cardSummary),
    )
  );
}
