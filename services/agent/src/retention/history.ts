import type { Db } from "@jiaoji/db";
import { Uuid, type IDENTITY_INTERNAL, type InternalApi } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, eq, gt, sql } from "drizzle-orm";
import { conversations } from "../db";
import { eraseReferences } from "./store";
import type { Retire } from "./cache";

type Identity = Pick<InternalApi<typeof IDENTITY_INTERNAL>, "cards" | "isDeleting">;
type Context = { db: Db; identity: Identity; retire: Retire };
const batchSize = 300;

async function checkAccounts({ db, identity, retire }: Context, ids: string[]) {
  const { cards } = await identity.cards({ ids });
  let removed = 0;
  for (const card of cards) {
    const id = card.id.toLowerCase();
    if (card.status !== "deleting" || !ids.includes(id)) continue;
    if (!(await identity.isDeleting({ user_id: id })).deleting) continue;
    removed += await db.transaction((tx) => eraseReferences(tx, id, retire));
  }
  return removed;
}

// 旧消费者只清过注销者自己的会话，已确认过的事件不会自动重放。只读明确交付过的编号。
async function records(db: Db, cursor?: string) {
  return db
    .select({
      id: conversations.id,
      people: sql<unknown>`${conversations.state}->'review'->'expected_ids'`,
    })
    .from(conversations)
    .where(
      and(eq(conversations.module, "people"), cursor ? gt(conversations.id, cursor) : undefined),
    )
    .orderBy(conversations.id)
    .limit(100);
}

async function backfill(ctx: Context) {
  const ids = new Set<string>();
  let cursor: string | undefined,
    removed = 0;
  while (true) {
    const rows = await records(ctx.db, cursor);
    if (!rows.length) break;
    for (const row of rows) {
      if (!Array.isArray(row.people)) continue;
      for (const raw of row.people) {
        const id = Uuid.safeParse(raw);
        if (!id.success) continue;
        ids.add(id.data.toLowerCase());
        if (ids.size === batchSize) {
          removed += await checkAccounts(ctx, [...ids]);
          ids.clear();
        }
      }
    }
    cursor = rows.at(-1)!.id;
  }
  if (ids.size) removed += await checkAccounts(ctx, [...ids]);
  return removed;
}

export function historyCheck(ctx: Context, clock: () => Date) {
  let next = 0;
  return async () => {
    if (clock().getTime() < next) return 0;
    try {
      const count = await backfill(ctx);
      next = clock().getTime() + 86400000;
      return count;
    } catch {
      throw new AppError("unavailable", "历史找人记录清理未完成，稍后重试");
    }
  };
}
