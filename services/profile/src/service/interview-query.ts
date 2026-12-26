import { guidance } from "./first-step/guide";
import { builderDraft } from "./interview-policy";
import type { ProfileRuntime } from "./runtime";
import { ensureSession, loadDraft } from "./draft";
import { checklistFor, lensFor } from "./lens";
import { profileHeads } from "../db";
import { and, eq } from "drizzle-orm";
import { checklistOf, metaOf, readinessOf, type FactRow } from "../model";
import { materialDigest } from "./materials";
import { PROFILE_STAGES, type DraftDigest, type Fact } from "@jiaoji/schema";

export async function context(runtime: ProfileRuntime, userId: string) {
  const { db, identity } = runtime;

  const session = await ensureSession(db, userId);
  const { event, lens } = await lensFor(runtime, userId, session);
  const draft = builderDraft(await loadDraft(db, userId));
  const [head] = await db
    .select()
    .from(profileHeads)
    .where(and(eq(profileHeads.userId, userId), eq(profileHeads.scope, "global")));
  return {
    event,
    lens_kind: lens.lens,
    lens,
    phase: checklistOf({
      lens,
      stage: session.stage,
      facts: [],
      contactOpened: false,
      hasPhoto: false,
    }).phase,
    checklist: checklistFor(draft, session, lens, await identity.card(userId)),
    returning_user: Boolean(head?.publishedPubNo),
    readiness: readinessOf([...draft.rows.values()], lens.lens),
    first_step: guidance(session.firstStep, draft, Boolean(head?.publishedPubNo)),
    materials: await materialDigest(runtime, userId, session.firstStep?.materialIds),
    stage: session.stage,
    stages: PROFILE_STAGES.map((s) => `${s.id}（${s.label}）`),
    draft: [...draft.rows.values()].map((r) => ({
      id: r.id,
      block: r.blockType,
      text: r.text,
      origin: metaOf(r).origin,
      ...(r.status === "confirmed" ? {} : { needs_confirm: true }),
    })),
  };
}

export async function digest(
  runtime: ProfileRuntime,
  userId: string,
  sections?: string[],
): Promise<DraftDigest> {
  const { db } = runtime;

  const draft = builderDraft(await loadDraft(db, userId));
  const view = (row: FactRow) => ({
    id: row.id as never,
    text: row.text,
    status: row.status as "draft" | "confirmed",
    audience: row.audience as Fact["audience"],
    event_scoped: row.eventId !== null,
    user_edited: metaOf(row).by === "user",
    rev: row.rev,
  });
  const nodes = draft.nodes.filter(
    (n) => !sections || sections.includes(n.type) || sections.includes(n.id),
  );
  const placed = new Set(draft.nodes.flatMap((n) => n.factIds));
  return {
    draft_version: draft.rev,
    template: draft.template,
    blocks: nodes.map((n) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      hidden: n.hidden,
      user_locked: n.userLocked,
      facts: n.factIds.flatMap((id) => (draft.rows.get(id) ? [view(draft.rows.get(id)!)] : [])),
    })),
    unplaced: [...draft.rows.values()].filter((r) => !placed.has(r.id)).map(view),
    user_changes: [],
  };
}
