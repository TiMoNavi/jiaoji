import type { Db } from "@jiaoji/db";
import { MATCH_INTERNAL } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, eq, isNull } from "drizzle-orm";
import { conversations } from "./db";
import { lockPeople } from "./retention/store";
import type { MatchReview } from "./people-check";

export const ReviewHistory = MATCH_INTERNAL.sessionVisible.input
  .pick({ expected_ids: true, require_history: true })
  .refine(({ expected_ids, require_history }) => require_history || expected_ids.length === 0);

export function selectedState(state: unknown) {
  return (
    !!state && typeof state === "object" && "selectedEvent" in state && state.selectedEvent === true
  );
}

export function initialState(revision: string, people: boolean, selected?: true) {
  const link = { assistantRevision: revision, ...(selected ? { selectedEvent: true } : {}) };
  if (!people) return link;
  return { ...link, review: { expected_ids: [], require_history: false } };
}

// 没有复核记录的老对话不能冒充刚创建的空会话。
function binding(state: unknown) {
  if (
    !state ||
    typeof state !== "object" ||
    !("review" in state) ||
    !("assistantRevision" in state)
  )
    return;
  if (typeof state.assistantRevision !== "string" || !state.assistantRevision) return;
  const parsed = ReviewHistory.safeParse(state.review);
  if (parsed.success)
    return {
      assistantRevision: state.assistantRevision,
      ...(selectedState(state) ? { selectedEvent: true } : {}),
      review: parsed.data,
    };
}

function own(id: string, userId: string, eventId: string) {
  return and(
    eq(conversations.id, id),
    eq(conversations.userId, userId),
    eq(conversations.eventId, eventId),
    eq(conversations.module, "people"),
    isNull(conversations.deletedAt),
  );
}

async function confirmPeople(
  matches: MatchReview,
  id: string,
  userId: string,
  eventId: string,
  review: ReturnType<typeof ReviewHistory.parse>,
) {
  // 注销处理可能已在工具查询期间完成，锁内复验防止又存下已失效的关联。
  const { visible } = await matches.sessionVisible({
    user_id: userId,
    event_id: eventId,
    session_id: id,
    ...review,
  });
  if (!visible) throw new AppError("forbidden", "对话中的成员已不可用，请重新找人");
}

export function peopleRecords(db: Db, matches?: MatchReview) {
  return {
    async peopleHistory(id: string, userId: string, eventId: string) {
      const [record] = await db
        .select({ state: conversations.state })
        .from(conversations)
        .where(own(id, userId, eventId));
      return binding(record?.state)?.review;
    },
    async rememberPeople(id: string, userId: string, eventId: string, ids: string[]) {
      const target = own(id, userId, eventId);
      await db.transaction(async (tx) => {
        await lockPeople(tx, ids, "review");
        // 同一轮可并行调用多个工具。先锁定再合并，不能漏掉先前交付的人。
        const [record] = await tx
          .select({ state: conversations.state })
          .from(conversations)
          .where(target)
          .for("update");
        const state = binding(record?.state);
        if (!state) throw new AppError("forbidden", "当前对话无法继续，请重新打开找人");
        const expected_ids = [...new Set([...state.review.expected_ids, ...ids])];
        const review = ReviewHistory.parse({ expected_ids, require_history: true });
        if (ids.length && matches) await confirmPeople(matches, id, userId, eventId, review);
        await tx
          .update(conversations)
          .set({ state: { ...state, review } })
          .where(target);
      });
    },
  };
}
