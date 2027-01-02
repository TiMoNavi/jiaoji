import type { Db } from "@jiaoji/db";
import { eq } from "drizzle-orm";
import { feedbackTotals, meetingFeedback, sharingFeedback } from "../db";
import {
  lockFeedback,
  protectFeedback,
  requireManager,
  unavailable,
  type FeedbackSources,
  type Transaction,
} from "./access";
import { feedbackReport } from "./report";

async function participants(sources: FeedbackSources, event_id: string) {
  const [{ members }, attendance] = await Promise.all([
    sources.signups.roster({ event_id }),
    sources.activities.attendance({ event_id }),
  ]);
  if (typeof attendance.enabled !== "boolean" || !Array.isArray(attendance.user_ids))
    throw unavailable();
  const checked = attendance.enabled ? new Set(attendance.user_ids) : null;
  const people = new Map<string, string>();
  for (const { id, role, admission_id } of members) {
    // roster.role 对应原身份，兼任管理员的参加者仍然是 member。
    if (role !== "member" || (checked && !checked.has(id))) continue;
    if (!admission_id) throw unavailable();
    people.set(id, admission_id);
  }
  const ids = [...people.keys()];
  for (let i = 0; i < ids.length; i += 500) {
    const batch = ids.slice(i, i + 500);
    const { cards } = await sources.identity.cards({ ids: batch });
    const status = new Map(cards.map((card) => [card.id, card.status]));
    for (const id of batch) {
      if (!status.has(id)) throw unavailable();
      if (status.get(id) !== "active") people.delete(id);
    }
  }
  return { checked: attendance.enabled, people };
}

export async function frozen(tx: Transaction, eventId: string) {
  const [row] = await tx.select().from(feedbackTotals).where(eq(feedbackTotals.eventId, eventId));
  return row?.sections;
}

export async function computeSections(tx: Transaction, sources: FeedbackSources, eventId: string) {
  const { checked, people } = await participants(sources, eventId);
  const answers = await tx
    .select({
      userId: meetingFeedback.userId,
      admissionId: meetingFeedback.admissionId,
      answer: meetingFeedback.answer,
      recommended: meetingFeedback.recommended,
    })
    .from(meetingFeedback)
    .where(eq(meetingFeedback.eventId, eventId));
  const shares = await tx
    .select()
    .from(sharingFeedback)
    .where(eq(sharingFeedback.eventId, eventId));
  return feedbackReport(checked, people, answers, shares);
}

export function summary(db: Db, sources: FeedbackSources, userId: string, eventId: string) {
  return protectFeedback(() =>
    db.transaction(async (tx) => {
      await lockFeedback(tx, eventId);
      const actor = await requireManager(sources, userId, eventId);
      const stored = await frozen(tx, eventId);
      const sections = stored ?? (await computeSections(tx, sources, eventId));
      const current = await requireManager(sources, userId, eventId);
      if (actor.admissionId !== current.admissionId) throw unavailable();
      return { sections };
    }),
  );
}
