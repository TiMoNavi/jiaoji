import { outbox } from "@jiaoji/db";
import { outboxMessage } from "@jiaoji/schema";
import type { Row, Transaction } from "./types";

/** 与板块本次写入一起提交。页面收到的只是重读范围。 */
export function recordActivityChange(
  tx: Pick<Transaction, "insert">,
  { id, eventId }: Pick<Row, "id" | "eventId">,
) {
  return tx
    .insert(outbox)
    .values(
      outboxMessage("activity.instance.changed", eventId, { event_id: eventId, activity_id: id }),
    );
}
