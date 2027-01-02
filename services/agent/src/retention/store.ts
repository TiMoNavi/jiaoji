import type { EventTx } from "@jiaoji/service-kit";
import { and, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import { conversations, agentRuns, toolCalls, messages } from "../db";
import type { Retire } from "./cache";

// 注销按同一组编号排队。并发推荐结果在拿到锁后必须再次确认这些人仍可用。
export async function lockPeople(tx: EventTx, people: string[], mode: "review" | "erase") {
  if (!people.length) return;
  const ids = JSON.stringify([...new Set(people.map((id) => id.toLowerCase()))].sort());
  const lock = mode === "review" ? sql`pg_advisory_xact_lock_shared` : sql`pg_advisory_xact_lock`;
  await tx.execute(sql`
    select ${lock}(hashtext('agent:person:'||person))
    from jsonb_array_elements_text(${ids}::jsonb) as people(person)
    order by person
  `);
}

async function removeBatch(tx: EventTx, ids: string[], retire?: Retire) {
  const linked = inArray(agentRuns.conversationId, ids);
  const runs = await tx
    .select({ id: agentRuns.runId })
    .from(agentRuns)
    .where(linked)
    .orderBy(agentRuns.runId)
    .for("update");
  const runIds = runs.map((row) => row.id);
  // 先失效回放和工具委派。失败时整批事务回滚，记录仍可定位，重试可再次删除同一批缓存。
  await retire?.(ids, runIds);
  if (runIds.length) {
    const affected = tx.select({ id: agentRuns.runId }).from(agentRuns).where(linked);
    await tx.delete(toolCalls).where(inArray(toolCalls.runId, affected));
    await tx.update(agentRuns).set({ conversationId: null }).where(linked);
  }
  await tx.delete(messages).where(inArray(messages.conversationId, ids));
  await tx.delete(conversations).where(inArray(conversations.id, ids));
}

async function removeSelected(tx: EventTx, where: SQL, retire?: Retire) {
  let count = 0;
  while (true) {
    const rows = await tx
      .select({ id: conversations.id })
      .from(conversations)
      .where(where)
      .orderBy(conversations.id)
      .limit(100)
      .for("update");
    if (!rows.length) return count;
    await removeBatch(
      tx,
      rows.map((row) => row.id),
      retire,
    );
    count += rows.length;
  }
}

export function eraseEventPeople(tx: EventTx, eventId: string, retire: Retire) {
  return removeSelected(
    tx,
    and(eq(conversations.module, "people"), eq(conversations.eventId, eventId))!,
    retire,
  );
}

// 只凭确实交付的候选编号判断关联，不搜索标题、正文或其他模块的状态。
function referencesPerson(id: string) {
  const path = sql`${conversations.state}->'review'->'expected_ids'`;
  return sql`exists (
 select 1 from jsonb_array_elements_text(
   case when jsonb_typeof(${path})='array' then ${path} else '[]'::jsonb end
 ) as history(person) where lower(person)=${id.toLowerCase()}
 )`;
}

export async function eraseReferences(tx: EventTx, userId: string, retire: Retire) {
  await lockPeople(tx, [userId], "erase");
  const related = and(eq(conversations.module, "people"), referencesPerson(userId));
  return removeSelected(tx, related!, retire);
}

/** 本人清空全部对话；别人只清已证明交付过此人的找人对话。用量去关联后保留。 */
export async function eraseConversations(
  tx: EventTx,
  userId: string,
  retire?: Retire,
  includeLinked = true,
) {
  await lockPeople(tx, [userId], "erase");
  const linked = includeLinked
    ? and(eq(conversations.module, "people"), referencesPerson(userId))
    : undefined;
  await removeSelected(tx, or(eq(conversations.userId, userId), linked)!, retire);
}
