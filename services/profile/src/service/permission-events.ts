import { outbox } from "@jiaoji/db";
import { AUDIENCE_RANK, outboxMessage } from "@jiaoji/schema";
import { and, eq, inArray } from "drizzle-orm";
import { facts } from "../db";
import type { FactRow } from "../model";
import type { Draft, DraftTransaction } from "./types";

type Previous = Pick<FactRow, "audience" | "aiUse">;
type Change = "audience_tightened" | "audience_loosened" | "ai_use_changed";

function permissionChanges(previous: Previous, row: FactRow) {
  const changes: Change[] = [];
  if (previous.audience !== row.audience)
    changes.push(
      AUDIENCE_RANK[previous.audience] < AUDIENCE_RANK[row.audience]
        ? "audience_tightened"
        : "audience_loosened",
    );
  const before = new Set(previous.aiUse);
  const after = new Set(row.aiUse);
  if (before.size !== after.size || row.aiUse.some((use) => !before.has(use)))
    changes.push("ai_use_changed");
  return changes.map((change) =>
    outboxMessage("profile.fact.changed", row.userId, {
      user_id: row.userId,
      fact_ids: [row.id],
      event_id: row.eventId,
      change,
    }),
  );
}

/** 写入旧事实前比较用途，通知只含标识和变更类型，索引按当前权限重读。 */
export async function notifyPermissionChanges(tx: DraftTransaction, userId: string, draft: Draft) {
  const changed = [...draft.changed.values()].filter((row) => row.rev > 1);
  if (!changed.length) return;
  const previous = await tx
    .select({ id: facts.id, audience: facts.audience, aiUse: facts.aiUse })
    .from(facts)
    .where(
      and(
        eq(facts.userId, userId),
        inArray(
          facts.id,
          changed.map((row) => row.id),
        ),
      ),
    );
  const current = new Map(previous.map((row) => [row.id, row]));
  const removed = changed.filter((row) => row.status === "withdrawn" && current.has(row.id));
  if (removed.length) {
    const fact_ids = removed.map((row) => row.id);
    await tx
      .insert(outbox)
      .values(outboxMessage("profile.withdrawn", userId, { user_id: userId, fact_ids }));
  }
  const messages = changed.flatMap((row) => {
    const old = current.get(row.id);
    return old && row.status !== "withdrawn" ? permissionChanges(old, row) : [];
  });
  if (messages.length) await tx.insert(outbox).values(messages);
}
