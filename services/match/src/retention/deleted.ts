import { createConsumer, type ConsumerOptions } from "@jiaoji/service-kit";
import { lockFeedback, type Transaction } from "../feedback/access";
import { clearOwnerFeedback, removeEventFeedback } from "../feedback/retention";
import { eraseEventJournal, eraseUserJournal } from "../journal/index";
import { lockOwner } from "../needs/access";
import { clearOwnerNeeds, removeEventNeeds } from "../needs/retention";
import { stateKey } from "./lease";
import { bounded, protect, unavailable, type Context } from "./types";

async function eraseAccount(ctx: Context, tx: Transaction, userId: string) {
  await lockOwner(tx, userId);
  const { deleting } = await bounded(ctx.sources.identity.isDeleting({ user_id: userId }));
  if (deleting === false) return;
  if (deleting !== true) throw unavailable();
  await bounded(ctx.eraseUser(userId, tx), 15_000);
  await clearOwnerNeeds(tx, userId);
  await clearOwnerFeedback(tx, userId);
  await eraseUserJournal(tx, userId);
}

/** gates 按指定编号连草稿一并查询。只有空列表能确认活动确实已删除。 */
export async function gateFor(ctx: Context, eventId: string) {
  const { events } = await bounded(ctx.sources.events.gates({ event_ids: [eventId] }));
  if (!Array.isArray(events)) throw unavailable();
  if (events.length === 0) return null;
  const [gate] = events;
  if (events.length !== 1 || gate?.id.toLowerCase() !== eventId) throw unavailable();
  return gate;
}

export async function clearDeleted(ctx: Context, tx: Transaction, id: string) {
  await bounded(ctx.eraseEvent(id, tx), 15_000);
  await eraseEventJournal(tx, id);
  await removeEventNeeds(tx, id);
  await removeEventFeedback(tx, id);
  await bounded(ctx.redis.del(stateKey(id)));
}

export async function eraseIfDeleted(ctx: Context, tx: Transaction, id: string) {
  await lockFeedback(tx, id, true);
  if (await gateFor(ctx, id)) return false;
  await clearDeleted(ctx, tx, id);
  return true;
}

export function deletionConsumer(
  ctx: Context,
  options: Pick<ConsumerOptions, "stream" | "instance" | "retryAfterMs"> = {},
) {
  return createConsumer({
    ...options,
    db: ctx.db,
    redis: ctx.redis,
    name: "match-retention",
    handlers: {
      "account.deletion_requested": ({ payload }, tx) =>
        protect(() => eraseAccount(ctx, tx, payload.user_id.toLowerCase())),
      "event.deleted": ({ payload }, tx) =>
        protect(async () => {
          await eraseIfDeleted(ctx, tx, payload.event_id.toLowerCase());
        }),
    },
  });
}
