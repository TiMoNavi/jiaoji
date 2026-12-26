import type { Draft, SessionRow, DraftTransaction } from "./types";
import { builderSessions, profileHeads, publications } from "../db";
import { and, desc, eq } from "drizzle-orm";
import { outbox } from "@jiaoji/db";
import type { ProfileRuntime } from "./runtime";
import { lensFor, prefetchLens } from "./lens";
import { ensureSession, loadDraft } from "./draft";
import { filterProfile } from "@jiaoji/policy";
import { AppError } from "@jiaoji/server";
import { assemble, ownerOf } from "./page";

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
  if (!confirmed.some((row) => row.blockType === "cover")) {
    throw new AppError("validation_failed", "还没有确认过的封面（一句话定位），先聊一聊再发布");
  }
  return confirmed;
}

async function freezePage(
  runtime: ProfileRuntime,
  transaction: DraftTransaction,
  userId: string,
  prefetched: Awaited<ReturnType<typeof prefetchLens>>,
  publicPage: boolean,
) {
  const { clock } = runtime;

  const session = await ensureSession(transaction, userId, true);
  const draft = await loadDraft(transaction, userId);
  const confirmed = confirmedFacts(draft);
  const pubNo = await publicationNumber(transaction, userId);
  const at = clock();
  const { lens } = await lensFor(runtime, userId, session, prefetched);
  const page = assemble(
    runtime,
    ownerOf(prefetched.user),
    {
      ...draft,
      rows: new Map(confirmed.map((r) => [r.id, r])),
    },
    lens,
  );
  const pageData = { ...page, meta: { publishedNo: pubNo, updatedAt: at.toISOString() } };
  await transaction.insert(publications).values({
    pageData,
    publicPage,
    userId,
    scope: "global",
    pubNo,
    layoutRev: draft.rev,
    factRevs: Object.fromEntries(confirmed.map((r) => [r.id, r.rev])),
    publishedAt: at,
  });
  const result = await markPublication(transaction, userId, draft, pubNo, at, session);
  return { ...result, pageData };
}

export async function publish(runtime: ProfileRuntime, userId: string, publicPage = false) {
  const { db, identity } = runtime;

  const prefetched = await prefetchLens(runtime, userId);
  const { pageData, ...result } = await db.transaction(async (tx) => {
    const transaction = tx as unknown as DraftTransaction;
    return freezePage(runtime, transaction, userId, prefetched, publicPage);
  });
  // 发布时默认允许用于推荐；关过的人不会被重新打开。授权归 identity，提交后再记；
  // 记不上不影响这次发布，下次发布会再记（接口可重复调用）。
  await identity
    .defaultMatchConsent(userId, new Date(result.published_at))
    .catch((error) => console.warn("记录推荐授权失败", error));
  return {
    ...result,
    public_page: publicPage,
    public_profile: publicPage
      ? filterProfile(pageData, { kind: "anyone" }, { sharedEvent: false })
      : null,
  };
}
