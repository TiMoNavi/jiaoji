import { z } from "zod";
import { Uuid, IsoDateTime } from "../common";
const label = z.string().min(1);
const action = z.enum([
  "view",
  "favorite",
  "scan",
  "create",
  "apply",
  "leave",
  "submit",
  "vote",
  "unvote",
  "score",
  "results",
  "complete",
  "enter_code",
  "ask_staff",
]);
export type ActivityHomeAction = z.infer<typeof action>;

export const moduleStatus = z.strictObject({
  activity_id: Uuid,
  title: label,
  status: z.enum(["closed", "upcoming", "available", "completed", "readonly", "blocked"]),
  actions: z.array(action),
  opens_at: IsoDateTime.nullable().optional(),
  closes_at: IsoDateTime.nullable().optional(),
});
