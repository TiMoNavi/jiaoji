import { IsoDateTime, Uuid } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { lockFeedback } from "../feedback/access";
import { freezeFeedback } from "../feedback/retention";
import { eraseEventJournal } from "../journal/index";
import { retentionPeriod } from "../needs/access";
import { anonymizeNeeds } from "../needs/retention";
import { clearDeleted, eraseIfDeleted, gateFor } from "./deleted";
import { reserve } from "./lease";
import { bounded, unavailable, type Context, type DueItem } from "./types";

function epoch(value: string | null) {
  const end = Date.parse(IsoDateTime.parse(value));
  if (!Number.isFinite(end)) throw unavailable();
  return end;
}

function due(ctx: Context, end: number) {
  const now = ctx.clock().getTime();
  if (!Number.isFinite(now)) throw unavailable();
  return now >= end + retentionPeriod;
}

function archive(ctx: Context, id: string, end: number) {
  return ctx.db.transaction(async (tx) => {
    await lockFeedback(tx, id, true);
    const gate = await gateFor(ctx, id);
    if (!gate) {
      await clearDeleted(ctx, tx, id);
      return false;
    }
    if (gate.status !== "published" || epoch(gate.ends_at) !== end || !due(ctx, end))
      throw unavailable();
    await freezeFeedback(tx, ctx.sources, id);
    await bounded(ctx.eraseEvent(id, tx), 15_000);
    await eraseEventJournal(tx, id);
    await anonymizeNeeds(tx, id);
    return true;
  });
}

// 不能让名单服务读到尚未落库的汇总。网络超时后由下一轮重试名单的幂等操作。
async function finishRoster(ctx: Context, event_id: string, ends_at: string) {
  try {
    const result = await bounded(
      ctx.sources.rosters.cleanup({ event_id, ends_at, summary_complete: true }),
      16_000,
    );
    if (result.cleaned !== true) throw unavailable();
    return true;
  } catch (error) {
    if (!(error instanceof AppError && error.code === "not_found")) throw unavailable();
    const gone = await ctx.db.transaction((tx) => eraseIfDeleted(ctx, tx, event_id));
    if (!gone) throw unavailable();
    return false;
  }
}

async function processOne(ctx: Context, item: DueItem) {
  const id = Uuid.parse(item.event_id).toLowerCase(),
    end = epoch(item.ends_at);
  if (!due(ctx, end)) return 0;
  const finish = await reserve(ctx.redis, id, end);
  if (!finish) return 0;
  let keep = false;
  try {
    if (await archive(ctx, id, end)) keep = await finishRoster(ctx, id, item.ends_at);
    return 1;
  } finally {
    await finish(keep);
  }
}

export async function sweep(ctx: Context) {
  let cursor: string | undefined;
  let total = 0,
    failed = false;
  while (true) {
    const input = cursor ? { cursor, limit: 100 } : { limit: 100 };
    const page = await bounded(ctx.sources.events.retentionDue(input));
    if (!Array.isArray(page.items) || page.items.length > input.limit) throw unavailable();
    for (const item of page.items) {
      try {
        total += await processOne(ctx, item);
      } catch {
        // 失败的场次不置完成标记，先让其他场次继续，最后统一通知轮询器重试。
        failed = true;
      }
    }
    if (page.next_cursor === null) break;
    const next = Uuid.parse(page.next_cursor).toLowerCase();
    if (next !== page.items.at(-1)?.event_id.toLowerCase() || (cursor && next <= cursor))
      throw unavailable();
    cursor = next;
  }
  if (failed) throw unavailable();
  return total;
}
