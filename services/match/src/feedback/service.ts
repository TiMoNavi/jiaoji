import type { Db } from "@jiaoji/db";
import type { CompletedShareAction, MeetingFeedback, ShareIntention } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { lockOwner } from "../needs/access";
import {
  assertBeforeCleanup,
  deadline,
  lockFeedback,
  participant,
  protectFeedback,
  type FeedbackSources,
} from "./access";
import { meeting, recordAction, sharing, type Context } from "./responses";
import { frozen, summary } from "./summary";

function forPerson(db: Db, sources: FeedbackSources, clock: () => Date) {
  return function run<T>(userId: string, eventId: string, action: (ctx: Context) => Promise<T>) {
    return protectFeedback(() =>
      db.transaction(async (tx) => {
        await lockOwner(tx, userId);
        await lockFeedback(tx, eventId);
        const until = await deadline(sources, eventId);
        const check = () => assertBeforeCleanup(until, clock);
        check();
        if (await frozen(tx, eventId)) throw new AppError("conflict", "本场个人反馈已经清理");
        const person = await participant(sources, userId, eventId);
        const result = await action({ tx, person, sources, check });
        check();
        return result;
      }),
    );
  };
}

export function createFeedbackService(
  db: Db,
  sources: FeedbackSources,
  clock: () => Date = () => new Date(),
) {
  const run = forPerson(db, sources, clock);
  return {
    meeting: (actor: string, event: string, grant: string) =>
      run(actor, event, (ctx) => meeting(ctx, grant)),
    answer: (actor: string, event: string, grant: string, input: MeetingFeedback) =>
      run(actor, event, (ctx) => meeting(ctx, grant, input)),
    sharing: (actor: string, event: string) => run(actor, event, (ctx) => sharing(ctx)),
    intention: (actor: string, event: string, input: ShareIntention) =>
      run(actor, event, (ctx) => sharing(ctx, { willingness: input.willingness })),
    share: (actor: string, event: string, input: CompletedShareAction) =>
      run(actor, event, (ctx) => recordAction(ctx, input)),
    summary: (actor: string, event: string) => summary(db, sources, actor, event),
  };
}

export type FeedbackService = ReturnType<typeof createFeedbackService>;
