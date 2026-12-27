import type { CompletedShareAction, MeetingFeedback, SharingFeedback } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, eq } from "drizzle-orm";
import { meetingFeedback, sharingFeedback } from "../db";
import type { FeedbackSources, PersonScope, Transaction } from "./access";

export interface Context {
  tx: Transaction;
  person: PersonScope;
  sources: FeedbackSources;
  check: () => void;
}

export async function meeting(
  context: Context,
  grantId: string,
  update?: MeetingFeedback,
): Promise<MeetingFeedback> {
  const { tx, person, sources, check } = context;
  const { eventId, userId, admissionId } = person;
  const eligibility = await sources.contact.meetingSource({
    event_id: eventId,
    user_id: userId,
    grant_id: grantId,
  });
  if (!eligibility.accepted) throw new AppError("not_found", "找不到可以反馈的介绍，请返回活动");
  check();
  const table = meetingFeedback;
  const same = eq(table.admissionId, admissionId);
  if (!update) {
    const [row] = await tx
      .select({ answer: table.answer })
      .from(table)
      .where(
        and(eq(table.eventId, eventId), eq(table.userId, userId), eq(table.grantId, grantId), same),
      );
    return { answer: row?.answer ?? "unknown" };
  }
  const set = { answer: update.answer, recommended: eligibility.recommendation_id !== null };
  const [row] = await tx
    .insert(table)
    .values({ ...person, grantId, ...set })
    .onConflictDoUpdate({
      target: [table.eventId, table.userId, table.grantId],
      set,
      setWhere: same,
    })
    .returning({ answer: table.answer });
  if (!row) throw new AppError("not_found", "介绍已失效，请返回活动");
  return row;
}

const visible = {
  willingness: sharingFeedback.willingness,
  saved: sharingFeedback.saved,
  copied: sharingFeedback.copied,
  shared: sharingFeedback.shared,
};

export async function sharing(
  { tx, person, check }: Context,
  patch?: Partial<SharingFeedback>,
): Promise<SharingFeedback> {
  const table = sharingFeedback;
  check();
  if (!patch) {
    const [row] = await tx
      .select(visible)
      .from(table)
      .where(
        and(
          eq(table.eventId, person.eventId),
          eq(table.userId, person.userId),
          eq(table.admissionId, person.admissionId),
        ),
      );
    return row ?? { willingness: "unknown", saved: false, copied: false, shared: false };
  }
  const [row] = await tx
    .insert(table)
    .values({ ...person, ...patch })
    .onConflictDoUpdate({
      target: [table.eventId, table.userId, table.admissionId],
      set: patch,
    })
    .returning(visible);
  return row!;
}

export async function recordAction(context: Context, input: CompletedShareAction) {
  const { person, sources } = context;
  const { at, public_page } = await sources.profiles.publishedAt({ user_id: person.userId });
  if (!at || +at !== Date.parse(input.published_at))
    throw new AppError("conflict", "主页版本已变更，请打开最新发布的主页后再试");
  if (input.action === "copied" && !public_page)
    throw new AppError("conflict", "请先打开主页公开链接");
  return sharing(context, { [input.action]: true });
}
