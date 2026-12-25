import { type Conversations } from "@jiaoji/server";
import { type CardReader } from "@jiaoji/server";
import type { InternalApi, PROFILE_INTERNAL } from "@jiaoji/schema";
import { randomInt, randomUUID } from "node:crypto";
import { eventChatEdits, eventMembers, eventProfiles, events } from "./db";
import { outbox } from "@jiaoji/db";
import { canInEvent, type EventPermission } from "@jiaoji/policy";
import type { Db } from "@jiaoji/db";
import {
  EMPTY_EVENT_INFO,
  type EventDuty,
  EventContext,
  EventInfo,
  INVITE_CODE_ALPHABET,
  INVITE_CODE_LENGTH,
  InviteCode,
  missingForPublish,
  outboxMessage,
  resolveEventSettings,
} from "@jiaoji/schema";
import type {
  EventEdit,
  EventKind,
  EventMember,
  EventPeople,
  EventRead,
  EventRole,
  EventStatus,
  EventSummary,
  JoinPolicy,
  MemberAction,
  MemberState,
  MyEvents,
  OwnedEvent,
  PeopleVisibility,
  PublicEvent,
  RegistrationState,
} from "@jiaoji/schema";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { isDeepStrictEqual } from "node:util";
import type { ObjectStore } from "@jiaoji/server";
import { AppError } from "@jiaoji/server";
import { buildEventProfile } from "./defaults";

type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];
type EventRow = typeof events.$inferSelect;
type MemberRow = typeof eventMembers.$inferSelect;

const notFound = () => new AppError("not_found", "活动不存在");

function newInviteCode() {
  return Array.from(
    { length: INVITE_CODE_LENGTH },
    () => INVITE_CODE_ALPHABET[randomInt(INVITE_CODE_ALPHABET.length)],
  ).join("");
}

function checkTimes(info: EventInfo) {
  if (info.starts_at && info.ends_at && Date.parse(info.ends_at) <= Date.parse(info.starts_at)) {
    throw new AppError("validation_failed", "结束时间要晚于开始时间");
  }
}

function checkComplete(info: EventInfo) {
  const missing = missingForPublish(info);
  if (missing.length > 0) {
    throw new AppError("validation_failed", `还差：${missing.join("、")}`, { missing });
  }
}

async function memberRow(tx: Db | Transaction, eventId: string, userId: string) {
  const [row] = await tx
    .select()
    .from(eventMembers)
    .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, userId)));
  return row;
}

/** 不含主办方的人数 */
async function counts(tx: Db | Transaction, eventIds: string[]) {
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

async function countsOf(tx: Db | Transaction, eventId: string) {
  return (await counts(tx, [eventId])).get(eventId) ?? { active: 0, pending: 0 };
}

/** 这个人对这场活动有没有这项权限。创建者之外的人必须还在场 */
function allowed(member: MemberRow | undefined, permission: EventPermission): boolean {
  if (!member) return false;
  if (member.role === "organizer") return true;
  return member.state === "active" && canInEvent(member, permission);
}

/** 对外的身份：能管理活动的人按主办方对待 */
const roleOf = (member: MemberRow): EventRole =>
  allowed(member, "manage") ? "organizer" : "member";

async function present(tx: Db | Transaction, row: EventRow, userId: string): Promise<OwnedEvent> {
  const count = await countsOf(tx, row.id);
  return {
    id: row.id,
    status: row.status as EventStatus,
    code: row.inviteCode,
    kind: row.kind as EventKind,
    audience: row.audience,
    join_policy: row.joinPolicy as JoinPolicy,
    people_visibility: row.peopleVisibility as PeopleVisibility,
    registration_paused: row.registrationPaused,
    join_deadline: row.joinDeadline?.toISOString() ?? null,
    announcement: row.announcement,
    settings: resolveEventSettings(row.settings),
    info: row.info,
    member_count: count.active,
    pending_count: count.pending,
    is_owner: row.createdBy === userId,
  };
}

/** 只有能管理的人拿得到活动本身，对其他人一律当作不存在；own 类操作对管理员说明原因 */
async function ownedForUpdate(
  tx: Transaction,
  userId: string,
  eventId: string,
  permission: "own" | "manage" = "manage",
) {
  const [row] = await tx.select().from(events).where(eq(events.id, eventId)).for("update");
  const member = row && (await memberRow(tx, eventId, userId));
  if (!row || !allowed(member, "manage")) throw notFound();
  if (!allowed(member, permission)) throw new AppError("forbidden", "只有创建者能做这个操作");
  return row;
}

async function saveProfile(tx: Transaction, row: EventRow) {
  const [latest] = await tx
    .select()
    .from(eventProfiles)
    .where(eq(eventProfiles.eventId, row.id))
    .orderBy(desc(eventProfiles.version))
    .limit(1);
  const version = (latest?.version ?? 0) + 1;
  const profile = buildEventProfile({
    kind: row.kind as EventKind,
    audience: row.audience,
    capacity: row.info.capacity,
    version,
  });
  await tx.insert(eventProfiles).values({ eventId: row.id, version, profile });
}

async function announce(tx: Transaction, eventId: string, userId: string, state: MemberState) {
  await tx.insert(outbox).values(
    outboxMessage("event.member.changed", eventId, {
      event_id: eventId,
      user_id: userId,
      state,
    }),
  );
}

async function freeCode(tx: Transaction) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = newInviteCode();
    const [taken] = await tx
      .select({ id: events.id })
      .from(events)
      .where(eq(events.inviteCode, code));
    if (!taken) return code;
  }
  throw new AppError("unavailable", "未能生成邀请码，请重试");
}

async function publishedByCode(tx: Db | Transaction, code: string, lock = false) {
  const parsed = InviteCode.safeParse(code.toUpperCase());
  if (!parsed.success) throw new AppError("not_found", "邀请码无效");
  const query = tx
    .select()
    .from(events)
    .where(and(eq(events.inviteCode, parsed.data), eq(events.status, "published")));
  const [row] = lock ? await query.for("update") : await query;
  if (!row) throw new AppError("not_found", "邀请码无效");
  return row;
}

/** null 表示清掉，undefined 表示不改 */
function toDate(value: string | null | undefined) {
  return value ? new Date(value) : value === null ? null : undefined;
}

/** 现在能不能报名：活动结束或过了截止时间算 closed，主办方暂停算 paused */
function registrationOf(row: EventRow, now: Date): RegistrationState {
  const ended = row.info.ends_at !== null && Date.parse(row.info.ends_at) < now.getTime();
  if (ended || (row.joinDeadline && row.joinDeadline.getTime() < now.getTime())) return "closed";
  return row.registrationPaused ? "paused" : "open";
}

/** 活动是不是已经结束（填了结束时间，并且已经过了）。没填结束时间的活动不会自己结束，要主办方点“结束” */
export function endedAt(info: { ends_at: string | null }, now: Date) {
  return info.ends_at !== null && Date.parse(info.ends_at) < now.getTime();
}

async function assertSeat(tx: Transaction, row: EventRow) {
  const { capacity } = row.info;
  if (capacity !== null && (await countsOf(tx, row.id)).active >= capacity) {
    throw new AppError("conflict", "名额已满");
  }
}

export function createEventService(
  db: Db,
  clock = () => new Date(),
  objects: ObjectStore | undefined,
  chats: Conversations,
  publications: Pick<InternalApi<typeof PROFILE_INTERNAL>, "publishedUserIds">,
  cardsOf: CardReader,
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
  const posterKey = (eventId: string, id: string) => `posters/${eventId}/${id}`;
  async function dropPoster(eventId: string, id?: string) {
    if (id) await objects?.delete([posterKey(eventId, id)]).catch(() => undefined);
  }

  async function save(tx: Transaction, userId: string, current: EventRow, edit: EventEdit) {
    const {
      kind,
      audience,
      join_policy: joinPolicy,
      people_visibility: peopleVisibility,
      registration_paused: registrationPaused,
      join_deadline: joinDeadline,
      announcement,
      settings,
      ...changes
    } = edit;
    const eventId = current.id;
    const info = EventInfo.parse({ ...current.info, ...changes });
    checkTimes(info);
    if (current.status === "published") checkComplete(info);
    const [row] = await tx
      .update(events)
      .set({
        info,
        kind,
        audience,
        joinPolicy,
        peopleVisibility,
        registrationPaused,
        // null 表示清掉截止时间，undefined 表示不改
        joinDeadline: toDate(joinDeadline),
        announcement,
        // 只改传来的项，其余保持
        settings: settings
          ? {
              ...current.settings,
              plaza: { ...current.settings.plaza, ...settings.plaza },
              album: { ...current.settings.album, ...settings.album },
            }
          : undefined,
        updatedAt: clock(),
      })
      .where(eq(events.id, eventId))
      .returning();
    const profileChanged =
      row!.kind !== current.kind ||
      row!.audience !== current.audience ||
      info.capacity !== current.info.capacity;
    if (row!.status === "published" && profileChanged) await saveProfile(tx, row!);
    return present(tx, row!, userId);
  }

  /** 我是有效成员或主办方的已发布活动，最近创建的在前 */
  async function memberEvents(userId: string): Promise<EventRow[]> {
    const rows = await db
      .select({ event: events, member: eventMembers })
      .from(eventMembers)
      .innerJoin(events, eq(events.id, eventMembers.eventId))
      .where(and(eq(eventMembers.userId, userId), eq(events.status, "published")))
      .orderBy(desc(events.createdAt));
    return rows
      .filter(({ member }) => member.state === "active" || member.role === "organizer")
      .map(({ event }) => event);
  }

  return {
    async create(userId: string, edit: EventEdit) {
      const {
        kind,
        audience,
        join_policy: joinPolicy,
        people_visibility: peopleVisibility,
        registration_paused: registrationPaused,
        join_deadline: joinDeadline,
        announcement,
        settings,
        ...changes
      } = edit;
      const info = EventInfo.parse({ ...EMPTY_EVENT_INFO, ...changes });
      checkTimes(info);
      return db.transaction(async (tx) => {
        const [row] = await tx
          .insert(events)
          .values({
            info,
            kind,
            audience,
            joinPolicy,
            peopleVisibility,
            registrationPaused,
            joinDeadline: toDate(joinDeadline),
            announcement,
            settings: resolveEventSettings(settings),
            createdBy: userId,
          })
          .returning();
        if (!row) throw new AppError("internal", "未能创建活动");
        await tx.insert(eventMembers).values({
          eventId: row.id,
          userId,
          role: "organizer",
          state: "active",
          joinedAt: clock(),
        });
        return present(tx, row, userId);
      });
    },

    async get(userId: string, eventId: string) {
      return db.transaction(async (tx) =>
        present(tx, await ownedForUpdate(tx, userId, eventId), userId),
      );
    },

    async update(userId: string, eventId: string, edit: EventEdit) {
      return db.transaction(async (tx) =>
        save(tx, userId, await ownedForUpdate(tx, userId, eventId), edit),
      );
    },

    async openChat(userId: string, eventId: string) {
      await this.get(userId, eventId);
      return chats.create(userId, "event", eventId);
    },

    /** 草稿可直接写，已发布的活动只把改动保存在本段对话里。确认时锁住同一场活动和对话。 */
    async chat(
      userId: string,
      eventId: string,
      conversationId: string,
      action?: { propose: EventEdit } | { id: string; apply: boolean },
    ): Promise<OwnedEvent> {
      const found = await chats.find(userId, conversationId, "event");
      if (!found || found.eventId !== eventId) throw notFound();
      return db.transaction(async (tx) => {
        // 活动行的锁同时挡住对待确认修改的并发读写
        const row = await ownedForUpdate(tx, userId, eventId);
        const [saved] = await tx
          .select({ state: eventChatEdits.state })
          .from(eventChatEdits)
          .where(eq(eventChatEdits.conversationId, conversationId));
        const state = saved?.state ?? {};
        const setState = async (next: typeof state) => {
          await tx
            .insert(eventChatEdits)
            .values({ conversationId, eventId, userId, state: next })
            .onConflictDoUpdate({
              target: eventChatEdits.conversationId,
              set: { state: next, updatedAt: clock() },
            });
        };
        const current = await present(tx, row, userId);
        const base = {
          ...row.info,
          kind: current.kind,
          audience: row.audience,
          join_policy: current.join_policy,
        };
        let pending = state.pending;
        if (action && "id" in action) {
          if (!pending || pending.id !== action.id)
            throw new AppError("conflict", "修改已变化，请重新核对预览");
          if (action.apply && !isDeepStrictEqual(base, pending.base)) {
            throw new AppError("conflict", "活动已在其他页面修改，请放弃这次修改后重新提出");
          }
          await setState({ ...state, pending: null });
          return action.apply ? save(tx, userId, row, pending.edit) : current;
        }
        if (row.status === "draft") {
          if (action) {
            const { kind, ...immediate } = action.propose;
            const updated =
              Object.keys(immediate).length > 0 ? await save(tx, userId, row, immediate) : current;
            const nextBase = {
              ...updated.info,
              kind: updated.kind,
              audience: updated.audience,
              join_policy: updated.join_policy,
            };
            if (kind && kind !== updated.kind) {
              pending = {
                id: randomUUID(),
                edit: { ...pending?.edit, kind },
                base: nextBase,
              };
            } else if (pending) {
              // Other draft fields stay editable in the live preview. Keep the pending type
              // confirmation based on that latest preview so confirming it does not conflict.
              pending = { ...pending, base: nextBase };
            }
            await setState({ ...state, pending: pending ?? null });
            if (!pending) return updated;
            return {
              ...updated,
              pending: { id: pending.id, edit: pending.edit },
              kind: pending.edit.kind ?? updated.kind,
            };
          }
          if (!pending) return current;
          return {
            ...current,
            pending: { id: pending.id, edit: pending.edit },
            kind: pending.edit.kind ?? current.kind,
          };
        }
        if (action) {
          const edit = { ...pending?.edit, ...action.propose };
          const info = EventInfo.parse({ ...row.info, ...edit });
          checkTimes(info);
          checkComplete(info);
          pending = { id: randomUUID(), edit, base: pending?.base ?? base };
          await setState({ ...state, pending });
        }
        if (!pending) return current;
        const { id, edit } = pending;
        return {
          ...current,
          pending: { id, edit },
          info: EventInfo.parse({ ...row.info, ...edit }),
          kind: edit.kind ?? current.kind,
          audience: edit.audience ?? current.audience,
          join_policy: edit.join_policy ?? current.join_policy,
        };
      });
    },

    async replacePoster(
      userId: string,
      eventId: string,
      image?: { bytes: Uint8Array; contentType: string },
    ) {
      if (!objects) throw new AppError("unavailable", "图片存储暂不可用");
      const posterId = image ? randomUUID() : undefined;
      if (image && posterId) {
        await this.get(userId, eventId);
        await objects.put(posterKey(eventId, posterId), image.bytes, image.contentType);
      }
      const result = await db
        .transaction(async (tx) => {
          const current = await ownedForUpdate(tx, userId, eventId);
          const [next] = await tx
            .update(events)
            .set({ settings: { ...current.settings, poster_id: posterId }, updatedAt: clock() })
            .where(eq(events.id, eventId))
            .returning();
          return { old: current.settings.poster_id, event: await present(tx, next!, userId) };
        })
        .catch(async (error) => {
          await dropPoster(eventId, posterId);
          throw error;
        });
      await dropPoster(eventId, result.old);
      return result.event;
    },

    async poster(id: string, source: { code: string } | { userId: string; eventId: string }) {
      const row =
        "code" in source
          ? await publishedByCode(db, source.code)
          : await this.get(source.userId, source.eventId);
      if (row.settings.poster_id !== id) throw notFound();
      const image = await objects?.get(posterKey(row.id, id));
      if (!image) throw notFound();
      return image;
    },

    async publish(userId: string, eventId: string) {
      return db.transaction(async (tx) => {
        const current = await ownedForUpdate(tx, userId, eventId);
        if (current.status === "published") return present(tx, current, userId);
        checkComplete(current.info);
        const [row] = await tx
          .update(events)
          .set({ status: "published", inviteCode: await freeCode(tx), updatedAt: clock() })
          .where(eq(events.id, eventId))
          .returning();
        await saveProfile(tx, row!);
        return present(tx, row!, userId);
      });
    },

    /** 作废旧邀请码，换一个新的。旧链接和旧海报随即失效 */
    async resetCode(userId: string, eventId: string) {
      return db.transaction(async (tx) => {
        const current = await ownedForUpdate(tx, userId, eventId);
        if (current.status !== "published") {
          throw new AppError("conflict", "发布后才有邀请码");
        }
        const [row] = await tx
          .update(events)
          .set({ inviteCode: await freeCode(tx), updatedAt: clock() })
          .where(eq(events.id, eventId))
          .returning();
        return present(tx, row!, userId);
      });
    },

    /** 复制成一场新的草稿：内容、类型、报名方式都带过去，日期、邀请码和成员不带 */
    async duplicate(userId: string, eventId: string) {
      return db.transaction(async (tx) => {
        const source = await ownedForUpdate(tx, userId, eventId, "own");
        const title = `${source.info.title}（复制）`.slice(0, 40);
        const info = { ...source.info, title, starts_at: null, ends_at: null };
        const [row] = await tx
          .insert(events)
          .values({
            info,
            kind: source.kind,
            audience: source.audience,
            joinPolicy: source.joinPolicy,
            peopleVisibility: source.peopleVisibility,
            settings: { ...source.settings, poster_id: undefined },
            createdBy: userId,
          })
          .returning();
        if (!row) throw new AppError("internal", "未能复制活动");
        await tx.insert(eventMembers).values({
          eventId: row.id,
          userId,
          role: "organizer",
          state: "active",
          joinedAt: clock(),
        });
        return present(tx, row, userId);
      });
    },

    /** 只能删草稿。发布过的活动有人报名、有邀请码，不能删 */
    async remove(userId: string, eventId: string) {
      const draft = async (tx: Transaction) => {
        const row = await ownedForUpdate(tx, userId, eventId, "own");
        if (row.status !== "draft") {
          throw new AppError("conflict", "已发布的活动不能删除，可以提前结束它");
        }
        return row;
      };
      // 解绑对话可能跨服务，不能夹在事务里：先确认能删，解绑，再删
      await db.transaction(draft);
      await chats.unbindEvent(eventId);
      const poster = await db.transaction(async (tx) => {
        const row = await draft(tx);
        await tx.delete(eventChatEdits).where(eq(eventChatEdits.eventId, eventId));
        await tx.delete(eventProfiles).where(eq(eventProfiles.eventId, eventId));
        await tx.delete(eventMembers).where(eq(eventMembers.eventId, eventId));
        await tx.delete(events).where(eq(events.id, eventId));
        await tx
          .insert(outbox)
          .values(outboxMessage("event.deleted", eventId, { event_id: eventId }));
        return row.settings.poster_id;
      });
      await dropPoster(eventId, poster);
    },

    /** 提前结束：把结束时间改成现在。已经开始的活动才能提前结束 */
    async endNow(userId: string, eventId: string) {
      return db.transaction(async (tx) => {
        const current = await ownedForUpdate(tx, userId, eventId, "own");
        const now = clock();
        if (current.status !== "published") throw new AppError("conflict", "发布之后才能结束");
        const { starts_at: start, ends_at: end } = current.info;
        if (end && Date.parse(end) <= now.getTime())
          throw new AppError("conflict", "活动已经结束了");
        if (!start || Date.parse(start) > now.getTime()) {
          throw new AppError("conflict", "活动还没开始，改开始时间或者直接删掉更合适");
        }
        const info = { ...current.info, ends_at: now.toISOString() };
        const [row] = await tx
          .update(events)
          .set({ info, updatedAt: now })
          .where(eq(events.id, eventId))
          .returning();
        return present(tx, row!, userId);
      });
    },

    async mine(userId: string): Promise<MyEvents> {
      const rows = await db
        .select({ event: events, member: eventMembers })
        .from(eventMembers)
        .innerJoin(events, eq(events.id, eventMembers.eventId))
        .where(
          and(eq(eventMembers.userId, userId), inArray(eventMembers.state, ["active", "pending"])),
        )
        .orderBy(desc(events.createdAt));
      const totals = await counts(
        db,
        rows.map((row) => row.event.id),
      );
      const summarize = ({ event, member }: { event: EventRow; member: MemberRow }) => {
        const role = roleOf(member);
        const state = member.state as MemberState;
        const summary: EventSummary = {
          id: event.id,
          status: event.status as EventStatus,
          // 待审批的人本来就是凭码进来的，保留链接让他能回到活动主页
          code: event.inviteCode,
          title: event.info.title,
          starts_at: event.info.starts_at,
          ends_at: event.info.ends_at,
          location: event.info.location,
          role,
          state,
          member_count: totals.get(event.id)?.active ?? 0,
        };
        return summary;
      };
      const all = rows.map(summarize);
      return {
        organized: all.filter((item) => item.role === "organizer"),
        joined: all.filter((item) => item.role === "member"),
      };
    },

    /**
     * 这个人现在“在做画像”所对应的活动：已发布、自己是有效成员或主办方、并且**还没结束**的那场（最近创建的优先）。
     * 活动结束后画像照样能做，只是不再带这场活动的信息（镜头、简介、面向人群）。
     */
    async currentEventId(userId: string): Promise<string | null> {
      return (await memberEvents(userId)).find((e) => !endedAt(e.info, clock()))?.id ?? null;
    },

    /**
     * 找人所对应的活动：优先还没结束的；都结束了就用最近的一场。活动像一个群组：结束只是不能再加入，
     * 之前的成员照样可以用本场的推荐（读得到的仍只有本场有效成员已发布并同意推荐的内容）。
     */
    async matchEventId(userId: string): Promise<string | null> {
      const all = await memberEvents(userId);
      return (all.find((e) => !endedAt(e.info, clock())) ?? all[0])?.id ?? null;
    },

    async publicByCode(code: string, userId: string | null): Promise<PublicEvent> {
      const row = await publishedByCode(db, code);
      const member = userId ? await memberRow(db, row.id, userId) : undefined;
      const { capacity } = row.info;
      return {
        code: row.inviteCode!,
        join_policy: row.joinPolicy as JoinPolicy,
        people_visibility: row.peopleVisibility as PeopleVisibility,
        announcement: row.announcement,
        settings: resolveEventSettings(row.settings),
        registration: registrationOf(row, clock()),
        join_deadline: row.joinDeadline?.toISOString() ?? null,
        info: row.info,
        full: capacity !== null && (await countsOf(db, row.id)).active >= capacity,
        viewer: userId
          ? {
              role: member ? roleOf(member) : null,
              duties: (member?.state === "active" ? member.duties : []) as EventDuty[],
              state: (member?.state as MemberState | undefined) ?? null,
              event_id: member?.role === "organizer" || member?.state === "active" ? row.id : null,
            }
          : null,
      };
    },

    /**
     * 活动主页上的参加者名单。主办方总能看到；其余人按 people_visibility：
     * members 要求已入场，public 谁都能看。14–17 周岁的成员只对本场的人显示（D5）。
     * 只给昵称、handle、身份和入场时间。
     */
    async people(code: string, userId: string | null): Promise<EventPeople> {
      const row = await publishedByCode(db, code);
      const viewer = userId ? await memberRow(db, row.id, userId) : undefined;
      const organizer = allowed(viewer, "manage");
      const insider = organizer || viewer?.state === "active";
      const visibility = row.peopleVisibility as PeopleVisibility;
      const total = (await countsOf(db, row.id)).active;
      const visible = organizer || visibility === "public" || (visibility === "members" && insider);
      if (!visible) return { visibility, visible: false, total, items: [] };
      const joined = await db
        .select({
          userId: eventMembers.userId,
          role: eventMembers.role,
          joinedAt: eventMembers.joinedAt,
        })
        .from(eventMembers)
        .where(and(eq(eventMembers.eventId, row.id), eq(eventMembers.state, "active")))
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

    /** 主办方信息，给本场成员的助手用。负责人的名字和参加者名单同一条规则：名单不公开就不给 */
    async hosts(userId: string, eventId: string) {
      const [row] = await db.select().from(events).where(eq(events.id, eventId));
      const viewer = row && (await memberRow(db, row.id, userId));
      const organizer = allowed(viewer, "manage");
      if (!row || (!organizer && (viewer?.state !== "active" || row.status !== "published"))) {
        throw notFound();
      }
      const visible = organizer || row.peopleVisibility !== "organizer";
      const hosts = visible
        ? await db
            .select({ userId: eventMembers.userId })
            .from(eventMembers)
            .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.role, "organizer")))
        : [];
      const cards = await cardsOf(hosts.map((host) => host.userId));
      return {
        organizer_name: row.info.organizer_name,
        announcement: row.announcement,
        notes: row.info.notes,
        highlights: row.info.highlights.map(({ title, text }) => ({ title, text })),
        fee: row.info.fee,
        capacity: row.info.capacity,
        people: [...cards.values()]
          .filter((card) => card.status === "active")
          .map((card) => ({ id: card.id, name: card.displayName })),
        ...(visible ? {} : { note: "这场活动的名单不对参与者公开，只能告诉用户主办方名称" }),
      };
    },

    async brief(input: { event_id?: string; invite_code?: string }) {
      let row;
      if (input.invite_code) {
        row = await publishedByCode(db, input.invite_code).catch((error: unknown) => {
          if (error instanceof AppError && error.code === "not_found") return undefined;
          throw error;
        });
      } else if (input.event_id) {
        [row] = await db.select().from(events).where(eq(events.id, input.event_id));
      }
      return row ? { id: row.id, title: row.info.title, ends_at: row.info.ends_at ?? null } : null;
    },

    /** 主办方名单里核对上的人：直接入场。被移出过的仍然进不来 */
    async admit(userId: string, eventId: string, duties: EventDuty[]) {
      await db.transaction(async (tx) => {
        const [row] = await tx.select().from(events).where(eq(events.id, eventId)).for("update");
        if (!row || row.status !== "published") throw new AppError("not_found", "活动不存在");
        if (row.info.ends_at && Date.parse(row.info.ends_at) < clock().getTime()) {
          throw new AppError("gone", "活动已经结束");
        }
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
      return db.transaction(async (tx) => {
        const row = await publishedByCode(tx, code, true);
        const member = await memberRow(tx, row.id, userId);
        if (member?.state === "removed") {
          throw new AppError("forbidden", "主办方已经把你移出这场活动");
        }
        if (member && member.state !== "left") return { state: member.state as MemberState };
        if (row.info.ends_at && Date.parse(row.info.ends_at) < clock().getTime()) {
          throw new AppError("gone", "活动已经结束");
        }
        const registration = registrationOf(row, clock());
        if (registration === "paused") throw new AppError("conflict", "主办方暂时停止了报名");
        if (registration === "closed") throw new AppError("conflict", "报名已经截止");
        await assertSeat(tx, row);
        const state: MemberState = row.joinPolicy === "approval" ? "pending" : "active";
        const joinedAt = state === "active" ? clock() : null;
        await tx
          .insert(eventMembers)
          .values({ eventId: row.id, userId, state, joinedAt })
          .onConflictDoUpdate({
            target: [eventMembers.eventId, eventMembers.userId],
            set: { state, joinedAt },
          });
        await announce(tx, row.id, userId, state);
        return { state };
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
      const members = await db.transaction(async (tx) => {
        await ownedForUpdate(tx, userId, eventId);
        return tx
          .select()
          .from(eventMembers)
          .where(
            and(
              eq(eventMembers.eventId, eventId),
              inArray(eventMembers.state, ["active", "pending", "removed"]),
            ),
          )
          .orderBy(asc(eventMembers.createdAt));
      });
      // 名字和发布状态归别的服务，锁放开后再问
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
      await db.transaction(async (tx) => {
        const row = await ownedForUpdate(tx, userId, eventId);
        const target = await memberRow(tx, eventId, targetId);
        if (!target || target.state === "left") {
          throw new AppError("not_found", "这位成员不在活动中");
        }
        if (target.role === "organizer") throw new AppError("conflict", "不能对主办方做这个操作");
        if (target.duties.includes("admin") && row.createdBy !== userId) {
          throw new AppError("forbidden", "只有创建者能移出管理员");
        }
        if (action === "reject" && target.state !== "pending") {
          throw new AppError("conflict", "只能拒绝待审批的申请");
        }
        const state: MemberState = action === "approve" ? "active" : "removed";
        if (target.state === state) return;
        if (state === "active") await assertSeat(tx, row);
        await tx
          .update(eventMembers)
          .set({
            state,
            joinedAt: state === "active" ? clock() : target.joinedAt,
            ...(state === "removed" ? { duties: [] } : {}),
          })
          .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, targetId)));
        await announce(tx, eventId, targetId, state);
      });
    },

    async setDuties(userId: string, eventId: string, targetId: string, duties: EventDuty[]) {
      await db.transaction(async (tx) => {
        const row = await ownedForUpdate(tx, userId, eventId);
        const target = await memberRow(tx, eventId, targetId);
        if (!target || target.state !== "active") {
          throw new AppError("not_found", "这位成员不在活动中");
        }
        if (target.role === "organizer") throw new AppError("conflict", "创建者不需要另设身份");
        const touchesAdmin = target.duties.includes("admin") || duties.includes("admin");
        if (touchesAdmin && row.createdBy !== userId) {
          throw new AppError("forbidden", "只有创建者能任免管理员");
        }
        await tx
          .update(eventMembers)
          .set({ duties: [...new Set(duties)] })
          .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, targetId)));
      });
    },

    /** 画像模块和推荐模块的读接口。含面向人群，不要原样返回给浏览器 */
    async context(eventId: string): Promise<EventContext | null> {
      const [row] = await db
        .select()
        .from(events)
        .where(and(eq(events.id, eventId), eq(events.status, "published")));
      if (!row) return null;
      const [latest] = await db
        .select()
        .from(eventProfiles)
        .where(eq(eventProfiles.eventId, eventId))
        .orderBy(desc(eventProfiles.version))
        .limit(1);
      if (!latest) return null;
      return EventContext.parse({
        id: row.id,
        title: row.info.title,
        description: row.info.description,
        code: row.inviteCode ?? undefined,
        starts_at: row.info.starts_at ?? undefined,
        ends_at: row.info.ends_at ?? undefined,
        location: row.info.location,
        registered_count: (await countsOf(db, eventId)).active,
        profile: latest.profile,
      });
    },
  };
}

export type EventService = ReturnType<typeof createEventService>;

export function createEventRead(db: Db, service: EventService): EventRead {
  return {
    context: (eventId) => service.context(eventId),
    async isMember(eventId, userId) {
      return (await memberRow(db, eventId, userId))?.state === "active";
    },
    async lensOf(eventId) {
      return (await service.context(eventId))?.profile.lens.lens ?? null;
    },
  };
}
