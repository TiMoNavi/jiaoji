import { activeMaterialIds } from "./materials";
import { builderDraft } from "./interview-policy";
import type { LensConfig, ProfileStage } from "@jiaoji/schema";
import type { Card, Draft, SessionRow, DraftTransaction } from "./types";
import type { UserCard } from "@jiaoji/server";
import { checklistFor, lensFor, prefetchLens } from "./lens";
import { confirmSelection } from "./event";
import type { ProfileRuntime } from "./runtime";
import { pushCard } from "./cards";
import { readinessOf, thinNotes } from "../model";
import { ensureSession, loadDraft } from "./draft";
import { builderSessions } from "../db";
import { eq } from "drizzle-orm";

type StageRequest = { stage: ProfileStage; user_asked?: boolean };

function checkReview(
  input: StageRequest,
  draft: Draft,
  session: SessionRow,
  lens: LensConfig,
  user: UserCard | null,
) {
  if (input.stage === "review" && !input.user_asked) {
    const missing = checklistFor(draft, session, lens, user).entries.filter(
      (e) => e.required && !e.done,
    );
    if (missing.length) {
      return {
        ok: false as const,
        refused: true,
        missing: missing.map((m) => `${m.label}：已有 ${m.count}，至少 ${m.min}`),
        error: "可以先补问；如果对方明确想先看稿，带上 user_asked:true 再切换。",
      };
    }
  }
}

function reviewCards(
  runtime: ProfileRuntime,
  input: StageRequest,
  session: SessionRow,
  draft: Draft,
) {
  const shown: string[] = [];
  let pending: Array<{ id: string; block: string; text: string }> = [];
  const cards: Card[] = [];
  if (input.stage === "review") {
    // 看初稿是流程里固定的一步：整页预览和联系方式面板由界面自动放出，不靠模型记得
    cards.push(
      pushCard(runtime, session, "preview", {
        facts: [...draft.rows.keys()],
        variant: "page",
        caption: "整页初稿",
        auto: true,
      }),
    );
    shown.push("整页预览");
    if (!session.contactOpened) {
      session.contactOpened = true;
      cards.push(
        pushCard(runtime, session, "contact", {
          reason: "想让别人联系到你，可以在这里自己填，AI 看不到",
          auto: true,
        }),
      );
      shown.push("联系方式面板");
    }
    pending = [...draft.rows.values()]
      .filter((r) => r.status === "draft")
      .map((r) => ({ id: r.id, block: r.blockType, text: r.text }));
  }
  return { cards, shown, pending };
}

function stageResult(
  input: StageRequest,
  from: SessionRow["stage"],
  draft: Draft,
  lens: LensConfig,
  items: ReturnType<typeof reviewCards>,
) {
  const { cards, shown, pending } = items;
  const readiness =
    input.stage === "review" ? readinessOf([...draft.rows.values()], lens.lens) : undefined;
  const thin =
    input.stage === "review"
      ? thinNotes([...draft.rows.values()].filter((r) => r.status !== "withdrawn")).slice(0, 10)
      : [];
  return {
    ok: true as const,
    from,
    stage: input.stage,
    readiness,
    thin: thin.length ? thin : undefined,
    shown_automatically: shown.length ? shown : undefined,
    needs_confirm: pending.length ? pending : undefined,
    cards,
  };
}

export async function setStage(
  runtime: ProfileRuntime,
  userId: string,
  input: { stage: ProfileStage; user_asked?: boolean },
) {
  const { db, clock } = runtime;
  if (input.stage === "publish") {
    return {
      ok: false as const,
      error: "发布只能由本人在界面上点，不能由你切换。可以告诉对方页面右上角有发布按钮。",
    };
  }
  const prefetched = await prefetchLens(runtime, userId);
  const active = await activeMaterialIds(runtime, userId);
  await confirmSelection(runtime, prefetched);
  return db.transaction(async (tx) => {
    const transaction = tx as unknown as DraftTransaction;
    const session = await ensureSession(transaction, userId, true);
    const { lens } = await lensFor(runtime, userId, session, prefetched);
    const draft = builderDraft(
      await loadDraft(transaction, userId, runtime.selection),
      session.firstStep?.materialIds.filter((id) => active.includes(id)),
    );
    const refusal = checkReview(input, draft, session, lens, prefetched.user);
    if (refusal) return refusal;
    const from = session.stage;
    session.stage = input.stage;
    const items = reviewCards(runtime, input, session, draft);
    await transaction
      .update(builderSessions)
      .set({
        stage: session.stage,
        cards: session.cards,
        contactOpened: session.contactOpened,
        updatedAt: clock(),
      })
      .where(eq(builderSessions.userId, userId));
    return stageResult(input, from, draft, lens, items);
  });
}
