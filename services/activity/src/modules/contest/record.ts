import { contestScoring, Uuid, type ContestConfig } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { z } from "zod";
import type { ModuleAction } from "../../framework";
import { assertOpen, entryOf } from "./rules";
import type { ContestState } from "./results";

const input = z
  .strictObject({
    entry_id: Uuid,
    score: z.number().min(0).max(999999).optional(),
    rank: z.int().positive().max(9999).optional(),
    scoreline: z
      .string()
      .trim()
      .regex(/^\d{1,4}\s*[:：比-]\s*\d{1,4}$/u)
      .max(20)
      .optional(),
    clear: z.literal(true).optional(),
  })
  .refine(
    (row) => Boolean(row.clear) !== Boolean(row.score !== undefined || row.rank || row.scoreline),
  );

export const record: ModuleAction<ContestConfig, ContestState> = {
  input,
  roles: ["organizer"],
  whenClosed: "nobody",
  checkAvailability(context, { entry_id }: z.infer<typeof input>) {
    if (contestScoring(context.config) !== "manual")
      throw new AppError("conflict", "主办方未选择直接录入成绩");
    assertOpen(context);
    entryOf(context, entry_id);
  },
  apply({ state }, { clear, ...row }: z.infer<typeof input>) {
    const manual = { ...state.manual };
    if (clear) delete manual[row.entry_id];
    else manual[row.entry_id] = row;
    return { ...state, manual };
  },
};
