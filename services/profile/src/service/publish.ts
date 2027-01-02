import { verifyDraftPhotos } from "./photo-approval";
import type { Draft, SessionRow, DraftTransaction } from "./types";
import { builderSessions, profileHeads, publications } from "../db";
import { and, desc, eq } from "drizzle-orm";
import { outbox } from "@jiaoji/db";
import { confirmSelection } from "./event";
import type { ProfileRuntime } from "./runtime";
import { lensFor, prefetchLens } from "./lens";
import { ensureSession, loadDraft } from "./draft";
import { projectPage } from "./photo-view";
import { published } from "./publication-read";
import { publicationStatus } from "./publication-status";
import { AppError } from "@jiaoji/server";
import { assemble, ownerOf } from "./page";
import { sameSummaries, withSummaries } from "./story-sources";
import type { ConfirmedSummary } from "@jiaoji/schema";

async function publicationNumber(transaction: DraftTransaction, userId: string) {
  const [last] = await transaction
    .select({ no: publications.pubNo })
    .from(publications)
    .where(and(eq(publications.userId, userId), eq(publications.scope, "global")))
    .orderBy(desc(publications.pubNo))
    .limit(1);
  return (last?.no ?? 0) + 1;
}

async function markPublication(
  transaction: DraftTransaction,
  userId: string,
  draft: Draft,
  pubNo: number,
  at: Date,
  session: SessionRow,
) {
  await transaction
    .insert(profileHeads)
    .values({ userId, scope: "global", draftLayoutRev: draft.rev, publishedPubNo: pubNo })
    .onConflictDoUpdate({
      target: [profileHeads.userId, profileHeads.scope],
      set: { publishedPubNo: pubNo },
    });
  await transaction.insert(outbox).values({
    topic: "profile.published",
    key: userId,
    payload: { user_id: userId, scope: "global", pub_no: pubNo },
  });
  session.stage = "publish";
  await transaction
    .update(builderSessions)
    .set({ stage: "publish", updatedAt: at })
    .where(eq(builderSessions.userId, userId));
  return { pub_no: pubNo, published_at: at.toISOString() };
}

function confirmedFacts(draft: Draft) {
  const confirmed = [...draft.rows.values()].filter((row) => row.status === "confirmed");
  if (!confirmed.some((row) => row.blockType === "cover" || row.blockType === "interests")) {
    throw new AppError("validation_failed", "请先确认一句话介绍或一项兴趣，再发布画像");
  }
  return confirmed;
}

type PublishChoice = {
  publicPage: boolean;
  requestId?: string;
  draftVersion?: number;
  summaries: ConfirmedSummary[];
};

async function retryPublication(tx: DraftTransaction, userId: string, input: PublishChoice) {
  if (!input.requestId) return null;
  const [row] = await tx
    .select()
    .from(publications)
    .where(
      and(
        eq(publications.userId, userId),
        eq(publications.scope, "global"),
        eq(publications.requestId, input.requestId),
      ),
    );
  if (!row) return null;
  const head = await publicationStatus(tx, userId);
  if (
    row.pubNo !== head?.pubNo ||
    row.publicPage !== input.publicPage ||
    !sameSummaries(row.pageData, input.summaries) ||
    (input.summaries.length > 0 && head?.draftRev !== input.draftVersion) ||
    (input.draftVersion !== undefined && row.layoutRev !== input.draftVersion)
  ) {
    throw new AppError("conflict", "发布请求已过期或内容变化，请重新核对后发布");
  }
  return { pub_no: row.pubNo, published_at: row.publishedAt.toISOString() };
}

/** 本人确认时的名字随页面一起冻结，包括当时选用的默认名。 */
function snapshot(
  page: ReturnType<typeof assemble>,
  pubNo: number,
  at: Date,
  choice: PublishChoice,
  eventId?: string,
) {
  return {
    ...withSummaries(page, choice.summaries, choice.draftVersion, eventId),
    meta: { publishedNo: pubNo, updatedAt: at.toISOString() },
  };
}

async function freezePage(
  runtime: ProfileRuntime,
  tx: DraftTransaction,
  userId: string,
  prefetched: Awaited<ReturnType<typeof prefetchLens>>,
  choice: PublishChoice,
  checkPhotos: Awaited<ReturnType<typeof verifyDraftPhotos>>,
) {
  const session = await ensureSession(tx, userId, true);
  const previous = await retryPublication(tx, userId, choice);
  if (previous) return { ...previous, replayed: true };
  const draft = await loadDraft(tx, userId, runtime.selection);
  if (choice.draftVersion !== undefined && draft.rev !== choice.draftVersion)
    throw new AppError("version_conflict", "草稿有新修改，请刷新预览再发布");
  const confirmed = confirmedFacts(draft);
  checkPhotos(confirmed);
  const pubNo = await publicationNumber(tx, userId);
  const at = runtime.clock();
  const { lens } = await lensFor(runtime, userId, session, prefetched);
  const rows = new Map(confirmed.map((r) => [r.id, r]));
  const owner = ownerOf(prefetched.user, session.firstStep?.displayName);
  const page = assemble(runtime, owner, { ...draft, rows }, lens);
  const pageData = snapshot(page, pubNo, at, choice, prefetched.event?.id);
  await tx.insert(publications).values({
    pageData,
    publicPage: choice.publicPage,
    requestId: choice.requestId,
    userId,
    scope: "global",
    pubNo,
    layoutRev: draft.rev,
    factRevs: Object.fromEntries(confirmed.map((r) => [r.id, r.rev])),
    publishedAt: at,
  });
  const result = await markPublication(tx, userId, draft, pubNo, at, session);
  return { ...result, replayed: false };
}

export async function publish(
  runtime: ProfileRuntime,
  userId: string,
  publicPage = false,
  requestId?: string,
  draftVersion?: number,
  summaries: ConfirmedSummary[] = [],
) {
  const prefetched = await prefetchLens(runtime, userId);
  if (prefetched.user?.status !== "active") throw new AppError("not_found", "账号不可用，无法发布");
  const checkPhotos = await verifyDraftPhotos(runtime, userId);
  await confirmSelection(runtime, prefetched);
  const choice = { publicPage, requestId, draftVersion, summaries };
  const { replayed, ...result } = await runtime.db.transaction((tx) =>
    freezePage(runtime, tx as unknown as DraftTransaction, userId, prefetched, choice, checkPhotos),
  );
  // identity 只在此前没有任何授权选择时记录默认值；重复提交不重新开启推荐。
  if (!replayed)
    await runtime.identity
      .defaultMatchConsent(userId, new Date(result.published_at))
      .catch(() => console.warn("发布已保存，推荐授权暂时未能同步"));
  const page = publicPage ? await published(runtime, userId, true) : null;
  if (publicPage && page?.meta.publishedNo !== result.pub_no) {
    throw new AppError("conflict", "发布版本已变化，请刷新后查看");
  }
  return {
    ...result,
    public_page: publicPage,
    public_profile: page ? projectPage(page, { kind: "anyone" }, true) : null,
  };
}
