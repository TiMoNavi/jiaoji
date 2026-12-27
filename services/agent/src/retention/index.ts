import type { Db } from "@jiaoji/db";
import type { EVENT_INTERNAL, InternalApi, RetentionPage } from "@jiaoji/schema";
import type { EventTx } from "@jiaoji/service-kit";
import { AppError } from "@jiaoji/server";
import { createConversations } from "../public";
import { and, eq, inArray } from "drizzle-orm";
import { conversations } from "../db";
import { eraseEventPeople } from "./store";
import type { Retire } from "./cache";

type Events = Pick<InternalApi<typeof EVENT_INTERNAL>, "gates" | "retentionDue">;
type Context = { db: Db; events?: Events; clock: () => Date; retire: Retire };
const period = 30 * 86_400_000;

function unavailable() {
  return new AppError("unavailable", "活动对话清理未完成，稍后重试");
}

function validatePage({ items, next_cursor }: RetentionPage, cursor?: string) {
  let prior = cursor;
  for (const item of items) {
    const id = item.event_id.toLowerCase();
    if (prior && prior >= id) throw unavailable();
    prior = id;
  }
  if (next_cursor && (!items.length || next_cursor.toLowerCase() !== prior)) throw unavailable();
}

async function current(events: Events, ids: string[]) {
  const response = await events.gates({ event_ids: ids });
  const results = new Map<string, (typeof response.events)[number]>();
  for (const event of response.events) {
    const id = event.id.toLowerCase();
    if (!ids.includes(id) || results.has(id)) throw unavailable();
    results.set(id, event);
  }
  return results;
}

async function processPage(ctx: Context, events: Events, items: RetentionPage["items"]) {
  const ids = items.map((item) => item.event_id.toLowerCase());
  const related = await ctx.db
    .selectDistinct({ eventId: conversations.eventId })
    .from(conversations)
    .where(and(eq(conversations.module, "people"), inArray(conversations.eventId, ids)));
  if (!related.length) return { total: 0, failed: false };
  const latest = await current(
    events,
    related.map(({ eventId }) => eventId!),
  );
  let total = 0,
    failed = false;
  for (const item of items) {
    const id = item.event_id.toLowerCase(),
      gate = latest.get(id);
    const end = Date.parse(item.ends_at);
    if (gate?.status !== "published" || !gate.ends_at || Date.parse(gate.ends_at) !== end) continue;
    if (!(ctx.clock().getTime() >= end + period)) continue;
    try {
      total += await ctx.db.transaction((tx) => eraseEventPeople(tx, id, ctx.retire));
    } catch {
      failed = true;
    }
  }
  return { total, failed };
}

async function sweep(ctx: Context) {
  if (!ctx.events) throw unavailable();
  let cursor: string | undefined,
    total = 0,
    failed = false;
  do {
    const page = await ctx.events.retentionDue({ cursor, limit: 100 });
    validatePage(page, cursor);
    if (page.items.length) {
      const batch = await processPage(ctx, ctx.events, page.items);
      total += batch.total;
      failed ||= batch.failed;
    }
    cursor = page.next_cursor?.toLowerCase();
  } while (cursor);
  if (failed) throw unavailable();
  return total;
}

export function retention(ctx: Context) {
  return {
    async sweep() {
      try {
        return await sweep(ctx);
      } catch {
        throw unavailable();
      }
    },
    // 删除草稿先解绑后删场。先核对当前状态，清掉找人记录，再照旧解绑其他模块。
    async unbind(id: string) {
      if (!ctx.events) throw unavailable();
      const eventId = id.toLowerCase();
      const gate = (await current(ctx.events, [eventId])).get(eventId);
      if (gate && gate.status !== "draft")
        throw new AppError("conflict", "已发布的活动不能解除绑定");
      await ctx.db.transaction(async (tx) => {
        await eraseEventPeople(tx, eventId, ctx.retire);
        await createConversations(tx).unbindEvent(eventId);
      });
    },
    async deleted(tx: EventTx, id: string) {
      if (!ctx.events) throw unavailable();
      const eventId = id.toLowerCase();
      if (!(await current(ctx.events, [eventId])).size)
        await eraseEventPeople(tx, eventId, ctx.retire);
    },
  };
}
