import { Uuid } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { Context } from "hono";

export function requestedEvent(c: Context) {
  const values = c.req.queries("event_id");
  if (!values?.length) return undefined;
  const parsed = Uuid.safeParse(values[0]);
  if (values.length !== 1 || !parsed.success) {
    throw new AppError("validation_failed", "请选择一个有效的活动");
  }
  return parsed.data.toLowerCase();
}
