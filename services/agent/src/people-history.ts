import type { Db } from "@jiaoji/db";
import { MATCH_INTERNAL } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, eq, isNull } from "drizzle-orm";
import { conversations } from "./db";

export const ReviewHistory = MATCH_INTERNAL.sessionVisible.input
  .pick({ expected_ids: true, require_history: true })
  .refine(({ expected_ids, require_history }) => require_history || expected_ids.length === 0);

export function initialState(revision: string, people: boolean) {
  if (!people) return { assistantRevision: revision };
  return { assistantRevision: revision, review: { expected_ids: [], require_history: false } };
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
  if (parsed.success) return { assistantRevision: state.assistantRevision, review: parsed.data };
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

export function peopleRecords(db: Db) {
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
        await tx
          .update(conversations)
          .set({ state: { ...state, review } })
          .where(target);
      });
    },
  };
}
