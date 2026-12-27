import { approvedPage } from "./photo-approval";
import { hasCustomAvatar, projectPage } from "./photo-view";
import { assemble, ownerOf } from "./page";
import type { Draft, SessionRow, DraftTransaction } from "./types";
import { cardsFor } from "./cards";
import { lensFor, prefetchLens } from "./lens";
import { PROFILE_STAGES, type LensConfig } from "@jiaoji/schema";
import { profileHeads } from "../db";
import type { ProfileRuntime } from "./runtime";
import { checklistOf, defaultLens, metaOf, readinessOf, type FactRow } from "../model";
import { ensureSession, loadDraft, save } from "./draft";
import { seedLayout } from "./layout";
import { and, eq } from "drizzle-orm";

type DraftDisplay = {
  owner: ReturnType<typeof ownerOf>;
  draft: Draft;
  session: SessionRow;
  event: Awaited<ReturnType<typeof lensFor>>["event"];
  lens: LensConfig;
  head?: typeof profileHeads.$inferSelect;
};

function registrationFields(rows: FactRow[]) {
  const fields: Record<string, "role" | "skills"> = {};
  for (const row of rows) {
    const source = metaOf(row).registration;
    if (source) fields[row.id] = source.field;
  }
  return fields;
}

function showDraft(
  runtime: ProfileRuntime,
  { owner, draft, session, lens, head, event }: DraftDisplay,
) {
  // 侧栏始终按通用清单计算，活动清单只影响本场的访谈提示。
  const progress = {
    stage: session.stage,
    facts: [...draft.rows.values()],
    contactOpened: session.contactOpened,
    hasPhoto:
      Boolean(owner.avatar) ||
      [...draft.rows.values()].some((row) => row.role === "none" && row.blockType === "gallery"),
  };
  const { done, total } = checklistOf({ ...progress, lens: defaultLens() });
  return {
    owner_id: session.userId,
    registration: registrationFields(progress.facts),
    profile: projectPage(
      assemble(runtime, owner, draft, lens, {
        publishedNo: head?.publishedPubNo ?? undefined,
      }),
      { kind: "owner" },
    ),
    draft_version: draft.rev,
    stage: session.stage,
    stages: PROFILE_STAGES.map((s) => ({ id: s.id, label: s.label })),
    profile_progress: { done, total },
    checklist: checklistOf({ ...progress, lens }),
    readiness: readinessOf([...draft.rows.values()], lens.lens),
    pending: [...draft.rows.values()]
      .filter((r) => r.status === "draft")
      .map((r) => ({ id: r.id, block: r.blockType, text: r.text, quote: metaOf(r).quote })),
    lens: lens.lens,
    event: event ? { id: event.id, title: event.title } : null,
    published_no: head?.publishedPubNo ?? null,
    cards: cardsFor(session, draft)
      .slice(-12)
      .map(({ review: _review, interview: _interview, ...card }) => card),
  };
}

/** 给界面：草稿（本人视图）、阶段、清单、待确认、最近的卡片 */
export async function view(runtime: ProfileRuntime, userId: string) {
  const { db } = runtime;

  const prefetched = await prefetchLens(runtime, userId);
  const result = await db.transaction(async (tx) => {
    const transaction = tx as unknown as DraftTransaction;
    const session = await ensureSession(transaction, userId, true);
    const { event, lens } = await lensFor(runtime, userId, session, prefetched);
    const draft = await loadDraft(transaction, userId, runtime.selection);
    seedLayout(draft, lens);
    if (draft.layoutChanged)
      await save(runtime, transaction, userId, draft, session, lens, "system");
    const owner = ownerOf(prefetched.user, session.firstStep?.displayName);
    if (await hasCustomAvatar(transaction, userId)) owner.avatar = undefined;
    const [head] = await transaction
      .select()
      .from(profileHeads)
      .where(and(eq(profileHeads.userId, userId), eq(profileHeads.scope, "global")));
    return showDraft(runtime, { owner, draft, session, lens, head, event });
  });
  const approved = await approvedPage(runtime, userId, result.profile);
  return { ...result, profile: projectPage(approved, { kind: "owner" }) };
}
