import { and, eq } from "drizzle-orm";
import type { ResolveContentReport } from "@jiaoji/schema";
import { contentReports as reports } from "../db";
import type { Transaction } from "../service/types";
import { hideContent } from "./withdraw";
import { notify, recordReportChange } from "./notifications";
import {
  conflict,
  lockPublished,
  denied,
  present,
  record,
  type Access,
  type Moderation,
  type RecordRow,
} from "./records";

function sameDecision(row: RecordRow, access: Access, input: ResolveContentReport) {
  return (
    row.resolvedBy === access.userId &&
    row.decisionId === input.request_id.toLowerCase() &&
    row.version === input.version + 1 &&
    row.status === (input.decision === "hide" ? "hidden" : "kept")
  );
}

async function settle(
  tx: Transaction,
  selected: RecordRow,
  userId: string,
  input: ResolveContentReport,
  now: Date,
) {
  const hide = input.decision === "hide";
  const [chosen] = await tx
    .update(reports)
    .set({
      status: hide ? "hidden" : "kept",
      version: selected.version + 1,
      resolvedBy: userId,
      resolvedAt: now,
      decisionId: input.request_id,
    })
    .where(and(eq(reports.id, selected.id), eq(reports.status, "pending")))
    .returning();
  if (!chosen) throw conflict();
  if (!hide) return [chosen];
  const others = await tx
    .update(reports)
    .set({ status: "hidden", version: 2, resolvedBy: userId, resolvedAt: now })
    .where(
      and(
        eq(reports.eventId, selected.eventId),
        eq(reports.activityId, selected.activityId),
        eq(reports.targetId, selected.targetId),
        eq(reports.targetKind, selected.targetKind),
        eq(reports.status, "pending"),
      ),
    )
    .returning();
  await hideContent(tx, selected, now);
  return [chosen, ...others];
}

export async function decide(
  runtime: Moderation,
  access: Access,
  id: string,
  input: ResolveContentReport,
) {
  if (!access.manager) throw denied();
  const { eventId, userId } = access;
  return runtime.db.transaction(async (tx) => {
    await lockPublished(runtime, tx, access);
    const selected = await record(tx, access, id);
    if (sameDecision(selected, access, input)) return present(selected);
    if (selected.version !== input.version || selected.status !== "pending") throw conflict();
    const [used] = await tx
      .select({ id: reports.id })
      .from(reports)
      .where(
        and(
          eq(reports.eventId, eventId),
          eq(reports.resolvedBy, userId),
          eq(reports.decisionId, input.request_id),
        ),
      );
    if (used) throw conflict();
    const resolved = await settle(tx, selected, userId, input, runtime.clock());
    await notify(tx, resolved);
    await recordReportChange(tx, eventId);
    return present(resolved[0]!);
  });
}
