/**
 * 报名与成员的规则：凭邀请码报名、审批、退出、身份、名单。
 * 活动本身（状态、名额、截止时间）归 event，经内部接口问。
 */
import { outbox, type Db } from "@jiaoji/db";
import { eventRoleOf, memberCan, registrationState } from "@jiaoji/policy";
import {
  outboxMessage,
  type EVENT_INTERNAL,
  type EventDuty,
  type EventGate,
  type EventMember,
  type EventPeople,
  type EventRole,
  type InternalApi,
  type MemberAction,
  type MemberState,
  type Membership,
  type PeopleVisibility,
  type PROFILE_INTERNAL,
} from "@jiaoji/schema";
import { AppError, type CardReader } from "@jiaoji/server";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { eventMembers } from "./db";

type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];
type MemberRow = typeof eventMembers.$inferSelect;

export type SignupEvents = Pick<InternalApi<typeof EVENT_INTERNAL>, "gates">;
export type SignupPublications = Pick<InternalApi<typeof PROFILE_INTERNAL>, "publishedUserIds">;

const notFound = () => new AppError("not_found", "活动不存在");

async function memberRow(tx: Db | Transaction, eventId: string, userId: string) {
  const [row] = await tx
    .select()
    .from(eventMembers)
    .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, userId)));
  return row;
}

async function countsOf(tx: Db | Transaction, eventIds: string[]) {
  const result = new Map<string, { active: number; pending: number }>();
  if (eventIds.length === 0) return result;
  const rows = await tx
    .select({
      eventId: eventMembers.eventId,
      state: eventMembers.state,
      total: sql<number>`count(*)::int`,
    })
    .from(eventMembers)
    .where(and(inArray(eventMembers.eventId, eventIds), eq(eventMembers.role, "member")))
    .groupBy(eventMembers.eventId, eventMembers.state);
  for (const row of rows) {
    const entry = result.get(row.eventId) ?? { active: 0, pending: 0 };
    if (row.state === "active") entry.active = row.total;
    if (row.state === "pending") entry.pending = row.total;
    result.set(row.eventId, entry);
  }
  return result;
}

const activeCount = async (tx: Db | Transaction, eventId: string) =>
  (await countsOf(tx, [eventId])).get(eventId)?.active ?? 0;

/** 同一场活动的报名和审批排队，名额才数得准 */
const lockEvent = (tx: Transaction, eventId: string) =>
  tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${eventId}))`);

async function assertSeat(tx: Transaction, event: EventGate) {
  const { capacity, id } = event;
  if (capacity !== null && (await activeCount(tx, id)) >= capacity) {
    throw new AppError("conflict", "名额已满");
  }
}

const ended = (event: EventGate, now: Date) =>
  event.ends_at !== null && Date.parse(event.ends_at) < now.getTime();

async function announce(tx: Transaction, eventId: string, userId: string, state: MemberState) {
  await tx.insert(outbox).values(
    outboxMessage("event.member.changed", eventId, {
      event_id: eventId,
      user_id: userId,
      state,
    }),
  );
}

const present = (row: MemberRow): Membership => ({
  event_id: row.eventId,
  role: row.role as EventRole,
  duties: row.duties,
  state: row.state,
  joined_at: row.joinedAt?.toISOString() ?? null,
});

export function createSignupService(
  db: Db,
  {
    clock = () => new Date(),
    events,
    publications,
    cards: cardsOf,
  }: {
    clock?: () => Date;
    events: SignupEvents;
    publications: SignupPublications;
    cards: CardReader;
  },
) {
  // 画像服务连不上时名单照常返回，只是不标“有画像”
  const publishedAmong = (ids: string[]) =>
    publications.publishedUserIds({ ids }).then(
      (result) => new Set(result.ids),
      (error: unknown) => {
        console.warn("画像服务不可用", error);
        return new Set<string>();
      },
    );

  async function gate(eventId: string): Promise<EventGate | undefined> {
    return (await events.gates({ event_ids: [eventId] })).events[0];
  }

  async function byCode(code: string): Promise<EventGate> {
    const [event] = (await events.gates({ invite_code: code })).events;
    if (!event) throw new AppError("not_found", "邀请码无效");
    return event;
  }

  /** 我是有效成员或主办方的已发布活动，最近创建的在前 */
  async function memberEvents(userId: string): Promise<EventGate[]> {
    const rows = await db.select().from(eventMembers).where(eq(eventMembers.userId, userId));
    const ids = rows
      .filter((row) => row.state === "active" || row.role === "organizer")
      .map((row) => row.eventId);
    if (!ids.length) return [];
    const found = (await events.gates({ event_ids: ids })).events;
    return found
      .filter((event) => event.status === "published")
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  /** 只有能管理的人看得到名单和改成员，对其他人一律当作活动不存在 */
  async function requireManager(tx: Db | Transaction, userId: string, eventId: string) {
    if (!memberCan(await memberRow(tx, eventId, userId), "manage")) throw notFound();
  }

  /** 创建者在任何时候都算；其他人要已入场，且活动已发布 */
  async function standingRow(eventId: string, userId: string) {
    const row = await memberRow(db, eventId, userId);
    if (row?.role === "organizer") return row;
    if (row?.state !== "active") return null;
    return (await gate(eventId))?.status === "published" ? row : null;
  }

  async function activeIds(eventId: string) {
    const rows = await db
      .select({ userId: eventMembers.userId })
      .from(eventMembers)
      .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.state, "active")));
    return rows.map((row) => row.userId);
  }

  return {
    async membership(eventId: string, userId: string) {
      const row = await memberRow(db, eventId, userId);
      return row ? present(row) : null;
    },

    async memberships(userId: string) {
      const rows = await db.select().from(eventMembers).where(eq(eventMembers.userId, userId));
      return rows.map(present);
    },

    async roles(eventId: string, ids: string[]) {
      if (!ids.length) return [];
      const rows = await db
        .select({ id: eventMembers.userId, role: eventMembers.role })
        .from(eventMembers)
        .where(and(eq(eventMembers.eventId, eventId), inArray(eventMembers.userId, ids)));
      return rows.map((row) => ({ id: row.id, role: row.role as EventRole }));
    },

    async counts(eventIds: string[]) {
      const counts = await countsOf(db, eventIds);
      return [...counts].map(([event_id, count]) => ({ event_id, ...count }));
    },

    async organizers(eventId: string) {
      const rows = await db
        .select({ userId: eventMembers.userId })
        .from(eventMembers)
        .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.role, "organizer")));
      return rows.map((row) => row.userId);
    },

    async found(eventId: string, userId: string) {
      await db
        .insert(eventMembers)
        .values({ eventId, userId, role: "organizer", state: "active", joinedAt: clock() })
        .onConflictDoNothing();
    },

    async drop(eventId: string) {
      await db.delete(eventMembers).where(eq(eventMembers.eventId, eventId));
    },

    async sharedEvent(a: string, b: string): Promise<string | null> {
      const mine = await db
        .select({ id: eventMembers.eventId })
        .from(eventMembers)
        .where(and(eq(eventMembers.userId, a), eq(eventMembers.state, "active")));
      if (!mine.length) return null;
      const [hit] = await db
        .select({ id: eventMembers.eventId })
        .from(eventMembers)
        .where(
          and(
            eq(eventMembers.userId, b),
            eq(eventMembers.state, "active"),
            inArray(
              eventMembers.eventId,
              mine.map((row) => row.id),
            ),
          ),
        )
        .limit(1);
      return hit?.id ?? null;
    },

    activeIds,

    async role(eventId: string, userId: string): Promise<EventRole | null> {
      const row = await standingRow(eventId, userId);
      if (!row) return null;
      return row.role === "organizer" ? "organizer" : eventRoleOf(row);
    },

    async standing(eventId: string, userId: string) {
      const row = await standingRow(eventId, userId);
      if (!row) return null;
      return {
        role: eventRoleOf(row),
        participant: row.role === "member",
        onsite: memberCan(row, "onsite"),
      };
    },

    async roster(eventId: string) {
      const rows = await db
        .select({ id: eventMembers.userId, role: eventMembers.role })
        .from(eventMembers)
        .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.state, "active")));
      return rows.map((row) => ({ id: row.id, role: row.role as EventRole }));
    },

    /**
     * 画像访谈默认跟的那场：自己在场并且**还没结束**的（最近创建的优先）。
     * 活动结束后画像照样能做，只是不再带这场活动的信息。
     */
    async currentEventId(userId: string): Promise<string | null> {
      return (await memberEvents(userId)).find((e) => !ended(e, clock()))?.id ?? null;
    },

    /** 找人所对应的活动：优先还没结束的；都结束了就用最近的一场 */
    async matchEventId(userId: string): Promise<string | null> {
      const all = await memberEvents(userId);
      return (all.find((e) => !ended(e, clock())) ?? all[0])?.id ?? null;
    },

    /** 统计和导出：报过名的每个人（退出和移出的也算在记录里） */
    async report(eventId: string) {
      const event = await gate(eventId);
      const rows = await db.select().from(eventMembers).where(eq(eventMembers.eventId, eventId));
      return {
        title: event?.title ?? "",
        members: rows.map((row) => ({
          id: row.userId,
          state: row.state,
          organizer: row.role === "organizer",
          duties: row.duties,
          joined_at: row.joinedAt?.toISOString() ?? null,
        })),
      };
    },

    /** 主办方名单里核对上的人：直接入场。被移出过的仍然进不来 */
    async admit(userId: string, eventId: string, duties: EventDuty[]) {
      const event = await gate(eventId);
      if (!event || event.status !== "published") throw new AppError("not_found", "活动不存在");
      if (ended(event, clock())) throw new AppError("gone", "活动已经结束");
      await db.transaction(async (tx) => {
        await lockEvent(tx, eventId);
        const member = await memberRow(tx, eventId, userId);
        if (member?.state === "removed") {
          throw new AppError("forbidden", "主办方已经把你移出这场活动");
        }
        const merged = [...new Set([...(member?.duties ?? []), ...duties])] as EventDuty[];
        const joinedAt = member?.state === "active" ? member.joinedAt : clock();
        await tx
          .insert(eventMembers)
          .values({ eventId, userId, state: "active", joinedAt, duties: merged })
          .onConflictDoUpdate({
            target: [eventMembers.eventId, eventMembers.userId],
            set: { state: "active", joinedAt, duties: merged },
          });
        if (member?.state !== "active") await announce(tx, eventId, userId, "active");
      });
    },

    async join(userId: string, code: string): Promise<{ state: MemberState }> {
      const event = await byCode(code);
      return db.transaction(async (tx) => {
        await lockEvent(tx, event.id);
        const member = await memberRow(tx, event.id, userId);
        if (member?.state === "removed") {
          throw new AppError("forbidden", "主办方已经把你移出这场活动");
        }
        if (member && member.state !== "left") return { state: member.state as MemberState };
        if (ended(event, clock())) throw new AppError("gone", "活动已经结束");
        if (event.join_policy === "roster") {
          throw new AppError("forbidden", "这场活动只让名单上的人加入，请在活动页做名单核验");
        }
        const registration = registrationState(event, clock());
        if (registration === "paused") throw new AppError("conflict", "主办方暂时停止了报名");
        if (registration === "closed") throw new AppError("conflict", "报名已经截止");
        await assertSeat(tx, event);
        const state: MemberState = event.join_policy === "approval" ? "pending" : "active";
        const joinedAt = state === "active" ? clock() : null;
        await tx
          .insert(eventMembers)
          .values({ eventId: event.id, userId, state, joinedAt })
          .onConflictDoUpdate({
            target: [eventMembers.eventId, eventMembers.userId],
            set: { state, joinedAt },
          });
        await announce(tx, event.id, userId, state);
        return { state };
      });
    },

    /** 报名方式改成直接加入后，把等审批的人按申请先后放进来，名额满了就停 */
    async admitPending(eventId: string) {
      const event = await gate(eventId);
      if (!event || event.status !== "published" || event.join_policy !== "open") return;
      if (ended(event, clock())) return;
      await db.transaction(async (tx) => {
        await lockEvent(tx, eventId);
        const waiting = await tx
          .select({ userId: eventMembers.userId })
          .from(eventMembers)
          .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.state, "pending")))
          .orderBy(asc(eventMembers.createdAt));
        const free =
          event.capacity === null
            ? waiting.length
            : Math.max(0, event.capacity - (await activeCount(tx, eventId)));
        for (const { userId } of waiting.slice(0, free)) {
          await tx
            .update(eventMembers)
            .set({ state: "active", joinedAt: clock() })
            .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, userId)));
          await announce(tx, eventId, userId, "active");
        }
      });
    },

    async leave(userId: string, eventId: string) {
      await db.transaction(async (tx) => {
        const member = await memberRow(tx, eventId, userId);
        if (!member) throw notFound();
        if (member.role === "organizer") throw new AppError("conflict", "主办方不能退出自己的活动");
        if (member.state === "left" || member.state === "removed") return;
        await tx
          .update(eventMembers)
          .set({ state: "left", duties: [] })
          .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, userId)));
        await announce(tx, eventId, userId, "left");
      });
    },

    async members(userId: string, eventId: string): Promise<EventMember[]> {
      await requireManager(db, userId, eventId);
      const members = await db
        .select()
        .from(eventMembers)
        .where(
          and(
            eq(eventMembers.eventId, eventId),
            inArray(eventMembers.state, ["active", "pending", "removed"]),
          ),
        )
        .orderBy(asc(eventMembers.createdAt));
      const ids = members.map((member) => member.userId);
      const cards = await cardsOf(ids);
      const publishedIds = await publishedAmong(ids);
      return members.flatMap((member) => {
        const card = cards.get(member.userId);
        if (!card) return [];
        return [
          {
            user_id: member.userId,
            display_name: card.displayName,
            has_profile: publishedIds.has(member.userId),
            role: member.role as EventRole,
            duties: member.duties as EventDuty[],
            state: member.state as MemberState,
            joined_at: member.joinedAt?.toISOString() ?? null,
          },
        ];
      });
    },

    async setMember(userId: string, eventId: string, targetId: string, action: MemberAction) {
      const event = await gate(eventId);
      if (!event) throw notFound();
      await db.transaction(async (tx) => {
        await lockEvent(tx, eventId);
        await requireManager(tx, userId, eventId);
        const owner = (await memberRow(tx, eventId, userId))?.role === "organizer";
        const target = await memberRow(tx, eventId, targetId);
        if (!target || target.state === "left") {
          throw new AppError("not_found", "这位成员不在活动中");
        }
        if (target.role === "organizer") throw new AppError("conflict", "不能对主办方做这个操作");
        if (target.duties.includes("admin") && !owner) {
          throw new AppError("forbidden", "只有创建者能移出管理员");
        }
        if (action === "reject" && target.state !== "pending") {
          throw new AppError("conflict", "只能拒绝待审批的申请");
        }
        // 拒绝只是这次不通过，对方可以重新申请；移出才挡住以后的报名
        const state: MemberState =
          action === "approve" ? "active" : action === "reject" ? "left" : "removed";
        if (target.state === state) return;
        if (state === "active") await assertSeat(tx, event);
        await tx
          .update(eventMembers)
          .set({
            state,
            joinedAt: state === "active" ? clock() : target.joinedAt,
            ...(state === "active" ? {} : { duties: [] }),
          })
          .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, targetId)));
        await announce(tx, eventId, targetId, state);
      });
    },

    async setDuties(userId: string, eventId: string, targetId: string, duties: EventDuty[]) {
      await db.transaction(async (tx) => {
        await requireManager(tx, userId, eventId);
        const owner = (await memberRow(tx, eventId, userId))?.role === "organizer";
        const target = await memberRow(tx, eventId, targetId);
        if (!target || target.state !== "active") {
          throw new AppError("not_found", "这位成员不在活动中");
        }
        if (target.role === "organizer") throw new AppError("conflict", "创建者不需要另设身份");
        const touchesAdmin = target.duties.includes("admin") || duties.includes("admin");
        if (touchesAdmin && !owner) {
          throw new AppError("forbidden", "只有创建者能任免管理员");
        }
        await tx
          .update(eventMembers)
          .set({ duties: [...new Set(duties)] })
          .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, targetId)));
      });
    },

    /**
     * 活动主页上的参加者名单。主办方总能看到；其余人按 people_visibility：
     * members 要求已入场，public 谁都能看。14–17 周岁的成员只对本场的人显示（D5）。
     * 只给昵称、handle、身份和入场时间。
     */
    async people(code: string, userId: string | null): Promise<EventPeople> {
      const event = await byCode(code);
      const viewer = userId ? await memberRow(db, event.id, userId) : undefined;
      const organizer = memberCan(viewer, "manage");
      const insider = organizer || viewer?.state === "active";
      const visibility = event.people_visibility as PeopleVisibility;
      const total = await activeCount(db, event.id);
      const visible = organizer || visibility === "public" || (visibility === "members" && insider);
      if (!visible) return { visibility, visible: false, total, items: [] };
      const joined = await db
        .select({
          userId: eventMembers.userId,
          role: eventMembers.role,
          joinedAt: eventMembers.joinedAt,
        })
        .from(eventMembers)
        .where(and(eq(eventMembers.eventId, event.id), eq(eventMembers.state, "active")))
        .orderBy(asc(eventMembers.joinedAt));
      const cards = await cardsOf(joined.map((m) => m.userId));
      const rows = joined.flatMap((member) => {
        const card = cards.get(member.userId);
        return card?.status === "active"
          ? [{ ...member, name: card.displayName, handle: card.handle, ageBand: card.ageBand }]
          : [];
      });
      const publishedIds = await publishedAmong(rows.map((person) => person.userId));
      return {
        visibility,
        visible: true,
        total,
        items: rows
          .filter((person) => insider || person.ageBand === "adult")
          .map((person) => ({
            handle: person.handle,
            display_name: person.name,
            has_profile: publishedIds.has(person.userId),
            role: person.role as EventRole,
            joined_at: person.joinedAt?.toISOString() ?? null,
          })),
      };
    },
  };
}

export type SignupService = ReturnType<typeof createSignupService>;
