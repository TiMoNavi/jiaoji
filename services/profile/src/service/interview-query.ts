import { guidance } from "./first-step/guide";
import { builderDraft } from "./interview-policy";
import { confirmSelection } from "./event";
import type { ProfileRuntime } from "./runtime";
import { ensureSession, loadDraft } from "./draft";
import { checklistFor, lensFor } from "./lens";
import { profileHeads } from "../db";
import { and, eq } from "drizzle-orm";
import { checklistOf, metaOf, readinessOf, type FactRow } from "../model";
import { activeMaterialIds, materialDigest } from "./materials";
import { PROFILE_STAGES, type DraftDigest, type EventContext, type Fact } from "@jiaoji/schema";

/** 访谈需要步骤和找人目标，板块引导的可见性由活动主页单独核对。 */
function interviewEvent(event: EventContext | null) {
  if (!event) return null;
  const phases = event.profile.phases.map((phase) => {
    const copy = { ...phase };
    delete copy.guide;
    return copy;
  });
  return { ...event, profile: { ...event.profile, phases } };
}

function summary(row: FactRow) {
  return {
    id: row.id,
    block: row.blockType,
    text: row.text,
    origin: metaOf(row).origin,
    ...(row.status === "confirmed" ? {} : { needs_confirm: true }),
  };
}

export async function context(runtime: ProfileRuntime, userId: string) {
  const { db, identity } = runtime;

  const session = await ensureSession(db, userId);
  const { event, lens } = await lensFor(runtime, userId, session);
  const loaded = await loadDraft(db, userId, runtime.selection);
  const [head] = await db
    .select()
    .from(profileHeads)
    .where(and(eq(profileHeads.userId, userId), eq(profileHeads.scope, "global")));
  const user = await identity.card(userId);
  const materials = await materialDigest(runtime, userId, session.firstStep?.materialIds);
  await confirmSelection(runtime);
  const materialIds = materials.filter((item) => item.status === "ready").map((item) => item.id);
  const draft = builderDraft(loaded, materialIds);
  const step = session.firstStep ? { ...session.firstStep, materialIds } : null;
  return {
    event: interviewEvent(event),
    lens_kind: lens.lens,
    lens,
    phase: checklistOf({
      lens,
      stage: session.stage,
      facts: [],
      contactOpened: false,
      hasPhoto: false,
    }).phase,
    checklist: checklistFor(draft, session, lens, user),
    returning_user: Boolean(head?.publishedPubNo),
    readiness: readinessOf([...draft.rows.values()], lens.lens),
    first_step: guidance(step, draft, Boolean(head?.publishedPubNo), event?.profile.lens.lens),
    materials,
    stage: session.stage,
    stages: PROFILE_STAGES.map((s) => `${s.id}（${s.label}）`),
    draft: [...draft.rows.values()].map(summary),
  };
}

export async function digest(
  runtime: ProfileRuntime,
  userId: string,
  sections?: string[],
): Promise<DraftDigest> {
  const { db } = runtime;

  const loaded = await loadDraft(db, userId, runtime.selection);
  const selected = await activeMaterialIds(runtime, userId);
  await confirmSelection(runtime);
  const draft = builderDraft(loaded, selected);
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
