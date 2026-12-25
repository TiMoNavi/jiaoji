import { type Conversations } from "@jiaoji/server";
import { type CardReader } from "@jiaoji/server";
import type { EventGate, InternalApi, Membership, SIGNUP_INTERNAL } from "@jiaoji/schema";
import { randomInt, randomUUID } from "node:crypto";
import { eventChatEdits, eventProfiles, events } from "./db";
import { outbox } from "@jiaoji/db";
import { memberCan, registrationState, type EventPermission } from "@jiaoji/policy";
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
  EventRead,
  EventRole,
  EventStatus,
  EventSummary,
  JoinPolicy,
  MemberState,
  MyEvents,
  OwnedEvent,
  PeopleVisibility,
  PublicEvent,
} from "@jiaoji/schema";
import { and, desc, eq, inArray } from "drizzle-orm";
import { isDeepStrictEqual } from "node:util";
import type { ObjectStore } from "@jiaoji/server";
import { AppError } from "@jiaoji/server";
import { buildEventProfile } from "./defaults";

type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];
type EventRow = typeof events.$inferSelect;
/** 成员记录归 signup 服务 */
export type EventSignups = Pick<
  InternalApi<typeof SIGNUP_INTERNAL>,
  "membership" | "memberships" | "roles" | "counts" | "organizers" | "found" | "drop"
>;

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

const NO_ONE = { active: 0, pending: 0 };

async function countsOf(signups: EventSignups, eventId: string) {
  const { items } = await signups.counts({ event_ids: [eventId] });
  return items[0] ?? NO_ONE;
}

const memberOf = async (signups: EventSignups, eventId: string, userId: string) =>
  (await signups.membership({ event_id: eventId, user_id: userId })).member;

/** 对外的身份：能管理活动的人按主办方对待 */
const roleOf = (member: Membership): EventRole =>
  memberCan(member, "manage") ? "organizer" : "member";

type Counts = { active: number; pending: number };

function owned(row: EventRow, count: Counts, userId: string): OwnedEvent {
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

/** 人数归报名服务，要在事务外面问：不能拿着行锁等别的服务 */
const present = async (signups: EventSignups, row: EventRow, userId: string) =>
  owned(row, await countsOf(signups, row.id), userId);

/**
 * 只有能管理的人拿得到活动本身，对其他人一律当作不存在；own 类操作对管理员说明原因。
 * 身份归报名服务，同样在事务之前问。
 */
async function requireManager(
  signups: EventSignups,
  userId: string,
  eventId: string,
  permission: EventPermission = "manage",
) {
  const member = await memberOf(signups, eventId, userId);
  if (!memberCan(member, "manage")) throw notFound();
  if (!memberCan(member, permission)) throw new AppError("forbidden", "只有创建者能做这个操作");
}

async function lockedRow(tx: Transaction, eventId: string) {
  const [row] = await tx.select().from(events).where(eq(events.id, eventId)).for("update");
  if (!row) throw notFound();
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

/** 活动是不是已经结束（填了结束时间，并且已经过了）。没填结束时间的活动不会自己结束，要主办方点“结束” */
export function endedAt(info: { ends_at: string | null }, now: Date) {
  return info.ends_at !== null && Date.parse(info.ends_at) < now.getTime();
}

const gateOf = (row: EventRow): EventGate => ({
  id: row.id,
  title: row.info.title,
  status: row.status,
  invite_code: row.inviteCode,
  join_policy: row.joinPolicy,
  people_visibility: row.peopleVisibility,
  registration_paused: row.registrationPaused,
  join_deadline: row.joinDeadline?.toISOString() ?? null,
  capacity: row.info.capacity,
  ends_at: row.info.ends_at,
  created_at: row.createdAt.toISOString(),
});

export function createEventService(
  db: Db,
  clock = () => new Date(),
  objects: ObjectStore | undefined,
  chats: Conversations,
  signups: EventSignups,
  cardsOf: CardReader,
) {
  const posterKey = (eventId: string, id: string) => `posters/${eventId}/${id}`;
  async function dropPoster(eventId: string, id?: string) {
    if (id) await objects?.delete([posterKey(eventId, id)]).catch(() => undefined);
  }

  async function save(tx: Transaction, current: EventRow, edit: EventEdit) {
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
    return row!;
  }

  /** 建好活动后请报名服务记下创建者；记不上就把活动删掉，不留没人能管的活动 */
  async function found(row: EventRow, userId: string) {
    try {
      await signups.found({ event_id: row.id, user_id: userId });
    } catch (error) {
      await db.delete(events).where(eq(events.id, row.id));
      throw error;
    }
    return present(signups, row, userId);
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
      const created = await db.transaction(async (tx) => {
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
        return row;
      });
      return found(created, userId);
    },

    async get(userId: string, eventId: string) {
      await requireManager(signups, userId, eventId);
      const [row] = await db.select().from(events).where(eq(events.id, eventId));
      if (!row) throw notFound();
      return present(signups, row, userId);
    },

    async update(userId: string, eventId: string, edit: EventEdit) {
      await requireManager(signups, userId, eventId);
      const row = await db.transaction(async (tx) => save(tx, await lockedRow(tx, eventId), edit));
      return present(signups, row, userId);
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
      await requireManager(signups, userId, eventId);
      const count = await countsOf(signups, eventId);
      return db.transaction(async (tx): Promise<OwnedEvent> => {
        // 活动行的锁同时挡住对待确认修改的并发读写
        const row = await lockedRow(tx, eventId);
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
        const current = owned(row, count, userId);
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
          return action.apply ? owned(await save(tx, row, pending.edit), count, userId) : current;
        }
        if (row.status === "draft") {
          if (action) {
            const { kind, ...immediate } = action.propose;
            const updated =
              Object.keys(immediate).length > 0
                ? owned(await save(tx, row, immediate), count, userId)
                : current;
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
      await requireManager(signups, userId, eventId);
      const result = await db
        .transaction(async (tx) => {
          const current = await lockedRow(tx, eventId);
          const [next] = await tx
            .update(events)
            .set({ settings: { ...current.settings, poster_id: posterId }, updatedAt: clock() })
            .where(eq(events.id, eventId))
            .returning();
          return { old: current.settings.poster_id, row: next! };
        })
        .catch(async (error) => {
          await dropPoster(eventId, posterId);
          throw error;
        });
      await dropPoster(eventId, result.old);
      return present(signups, result.row, userId);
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
      await requireManager(signups, userId, eventId);
      const changed = await db.transaction(async (tx) => {
        const current = await lockedRow(tx, eventId);
        if (current.status === "published") return current;
        checkComplete(current.info);
        const [row] = await tx
          .update(events)
          .set({ status: "published", inviteCode: await freeCode(tx), updatedAt: clock() })
          .where(eq(events.id, eventId))
          .returning();
        await saveProfile(tx, row!);
        return row!;
      });
      return present(signups, changed, userId);
    },

    /** 作废旧邀请码，换一个新的。旧链接和旧海报随即失效 */
    async resetCode(userId: string, eventId: string) {
      await requireManager(signups, userId, eventId);
      const changed = await db.transaction(async (tx) => {
        const current = await lockedRow(tx, eventId);
        if (current.status !== "published") {
          throw new AppError("conflict", "发布后才有邀请码");
        }
        const [row] = await tx
          .update(events)
          .set({ inviteCode: await freeCode(tx), updatedAt: clock() })
          .where(eq(events.id, eventId))
          .returning();
        return row!;
      });
      return present(signups, changed, userId);
    },

    /** 复制成一场新的草稿：内容、类型、报名方式都带过去，日期、邀请码和成员不带 */
    async duplicate(userId: string, eventId: string) {
      await requireManager(signups, userId, eventId, "own");
      const copy = await db.transaction(async (tx) => {
        const source = await lockedRow(tx, eventId);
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
        return row;
      });
      return found(copy, userId);
    },

    /** 只能删草稿。发布过的活动有人报名、有邀请码，不能删 */
    async remove(userId: string, eventId: string) {
      const draft = async (tx: Transaction) => {
        const row = await lockedRow(tx, eventId);
        if (row.status !== "draft") {
          throw new AppError("conflict", "已发布的活动不能删除，可以提前结束它");
        }
        return row;
      };
      await requireManager(signups, userId, eventId, "own");
      // 解绑对话可能跨服务，不能夹在事务里：先确认能删，解绑，再删
      await db.transaction(draft);
      await chats.unbindEvent(eventId);
      const poster = await db.transaction(async (tx) => {
        const row = await draft(tx);
        await tx.delete(eventChatEdits).where(eq(eventChatEdits.eventId, eventId));
        await tx.delete(eventProfiles).where(eq(eventProfiles.eventId, eventId));
        await tx.delete(events).where(eq(events.id, eventId));
        await tx
          .insert(outbox)
          .values(outboxMessage("event.deleted", eventId, { event_id: eventId }));
        return row.settings.poster_id;
      });
      // 删完活动再清成员记录；清不掉也只是留下读不到的记录
      await signups.drop({ event_id: eventId }).catch((error: unknown) => {
        console.warn("成员记录没有清掉", error);
      });
      await dropPoster(eventId, poster);
    },

    /** 提前结束：把结束时间改成现在。已经开始的活动才能提前结束 */
    async endNow(userId: string, eventId: string) {
      await requireManager(signups, userId, eventId, "own");
      const ended = await db.transaction(async (tx) => {
        const current = await lockedRow(tx, eventId);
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
        return row!;
      });
      return present(signups, ended, userId);
    },

    async mine(userId: string): Promise<MyEvents> {
      const { items } = await signups.memberships({ user_id: userId });
      const members = new Map(
        items
          .filter((item) => item.state === "active" || item.state === "pending")
          .map((item) => [item.event_id, item]),
      );
      const rows = members.size
        ? await db
            .select()
            .from(events)
            .where(inArray(events.id, [...members.keys()]))
            .orderBy(desc(events.createdAt))
        : [];
      const totals = new Map(
        (await signups.counts({ event_ids: rows.map((row) => row.id) })).items.map((item) => [
          item.event_id,
          item.active,
        ]),
      );
      const all = rows.map((event): EventSummary => {
        const member = members.get(event.id)!;
        return {
          id: event.id,
          status: event.status as EventStatus,
          // 待审批的人本来就是凭码进来的，保留链接让他能回到活动主页
          code: event.inviteCode,
          title: event.info.title,
          starts_at: event.info.starts_at,
          ends_at: event.info.ends_at,
          location: event.info.location,
          role: roleOf(member),
          state: member.state as MemberState,
          member_count: totals.get(event.id) ?? 0,
        };
      });
      return {
        organized: all.filter((item) => item.role === "organizer"),
        joined: all.filter((item) => item.role === "member"),
      };
    },

    async publicByCode(code: string, userId: string | null): Promise<PublicEvent> {
      const row = await publishedByCode(db, code);
      const member = userId ? await memberOf(signups, row.id, userId) : undefined;
      const { capacity } = row.info;
      return {
        code: row.inviteCode!,
        join_policy: row.joinPolicy as JoinPolicy,
        people_visibility: row.peopleVisibility as PeopleVisibility,
        announcement: row.announcement,
        settings: resolveEventSettings(row.settings),
        registration: registrationState(gateOf(row), clock()),
        join_deadline: row.joinDeadline?.toISOString() ?? null,
        info: row.info,
        full: capacity !== null && (await countsOf(signups, row.id)).active >= capacity,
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

    /** 主办方信息，给本场成员的助手用。负责人的名字和参加者名单同一条规则：名单不公开就不给 */
    async hosts(userId: string, eventId: string) {
      const [row] = await db.select().from(events).where(eq(events.id, eventId));
      const viewer = row && (await memberOf(signups, row.id, userId));
      const organizer = memberCan(viewer, "manage");
      if (!row || (!organizer && (viewer?.state !== "active" || row.status !== "published"))) {
        throw notFound();
      }
      const visible = organizer || row.peopleVisibility !== "organizer";
      const hosts = visible ? (await signups.organizers({ event_id: eventId })).ids : [];
      const cards = await cardsOf(hosts);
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

    /** 报名服务判断能不能报名时要看的几项 */
    async gates(input: { event_ids?: string[]; invite_code?: string }): Promise<EventGate[]> {
      if (input.invite_code) {
        const row = await publishedByCode(db, input.invite_code).catch((error: unknown) => {
          if (error instanceof AppError && error.code === "not_found") return undefined;
          throw error;
        });
        return row ? [gateOf(row)] : [];
      }
      if (!input.event_ids?.length) return [];
      const rows = await db.select().from(events).where(inArray(events.id, input.event_ids));
      return rows.map(gateOf);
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
        registered_count: (await countsOf(signups, eventId)).active,
        profile: latest.profile,
      });
    },
  };
}

export type EventService = ReturnType<typeof createEventService>;

export function createEventRead(signups: EventSignups, service: EventService): EventRead {
  return {
    context: (eventId) => service.context(eventId),
    async isMember(eventId, userId) {
      return (await memberOf(signups, eventId, userId))?.state === "active";
    },
    async lensOf(eventId) {
      return (await service.context(eventId))?.profile.lens.lens ?? null;
    },
  };
}
