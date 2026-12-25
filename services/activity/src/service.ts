/**
 * 活动功能模块的通用部分：增删改实例、执行动作、按访问者给视图。
 * 只有本场已入场的成员和主办方能用。同一实例上的动作按行锁串行。
 */
import type { Db } from "@jiaoji/db";
import {
  ACTIVITY_LIMIT,
  type ActivityAction,
  type ActivityKind,
  type ActivityList,
  type ActivityView,
  type CreateActivity,
  type SIGNUP_INTERNAL,
  type EVENT_INTERNAL,
  type EntryFileList,
  type FILE_INTERNAL,
  type StartFileUpload,
  type InternalApi,
  type EventRole,
  type UpdateActivity,
  type ReportSection,
  type ReportTable,
} from "@jiaoji/schema";
import { AppError, type CardReader } from "@jiaoji/server";
import { log } from "@jiaoji/service-kit";
import { and, asc, eq, sql } from "drizzle-orm";
import { activities, activityActions } from "./db";
import type { AnyModule, ModuleContext, Resources } from "./framework";
import { MODULES } from "./registry";
import { rejectContacts } from "./text";

type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Row = typeof activities.$inferSelect;
type Viewer = ModuleContext<unknown, unknown>["actor"];

/** 这个人能不能做这个操作或查询 */
const permits = (rule: { roles: EventRole[]; onsite?: boolean }, actor: Viewer) =>
  rule.roles.includes(actor.role) ||
  (actor.participant && rule.roles.includes("member")) ||
  Boolean(rule.onsite && actor.onsite);
type Snapshot = { actor: Viewer; rows: Row[]; members: Map<string, EventRole> };

const notFound = () => new AppError("not_found", "没有这个板块");
const moduleOf = (kind: string): AnyModule => {
  const found = MODULES[kind as ActivityKind];
  if (!found) throw notFound();
  return found;
};

function parse(schema: AnyModule["config"], value: unknown) {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new AppError("validation_failed", "请检查填写的内容", result.error.issues);
  }
  return result.data;
}

/** 附件的字节和记录归 file 服务 */
export type ActivityFiles = InternalApi<typeof FILE_INTERNAL>;

/** 结束时间归 event 服务 */
export type ActivityEvents = Pick<InternalApi<typeof EVENT_INTERNAL>, "gates">;

/** 身份和名单归报名服务 */
export type ActivitySignups = Pick<InternalApi<typeof SIGNUP_INTERNAL>, "standing" | "roster">;

export function createActivityService(
  db: Db,
  clock: () => Date,
  cards: CardReader,
  signups: ActivitySignups,
  events: ActivityEvents,
  files?: ActivityFiles,
) {
  /** 活动结束后只留主办方补录。和身份一样，要在开事务之前问 */
  async function assertRunning(eventId: string, actor: Viewer) {
    if (actor.role === "organizer") return;
    const [event] = (await events.gates({ event_ids: [eventId] })).events;
    if (event?.ends_at && Date.parse(event.ends_at) < clock().getTime()) {
      throw new AppError("conflict", "活动已经结束了，需要补录请找主办方");
    }
  }

  /** 不是本场的人，一律当作活动不存在。要在开事务之前问，别占着连接等别的服务 */
  async function viewer(eventId: string, userId: string): Promise<Viewer> {
    const { standing } = await signups.standing({ event_id: eventId, user_id: userId });
    if (!standing) throw new AppError("not_found", "活动不存在");
    return { userId, ...standing };
  }

  async function manager(eventId: string, userId: string) {
    const who = await viewer(eventId, userId);
    if (who.role !== "organizer") throw new AppError("forbidden", "只有主办方能做这个操作");
    return who;
  }

  /** 同一场的板块增删改排队，数量上限和接线检查才作数 */
  const lockEvent = (tx: Transaction, eventId: string) =>
    tx.execute(sql`select pg_advisory_xact_lock(hashtext(${eventId}))`);

  /** 本场已入场的人 */
  async function membersOf(eventId: string) {
    const { members } = await signups.roster({ event_id: eventId });
    return new Map(members.map((m) => [m.id, m.role]));
  }

  /** 算视图和执行动作要用的东西；snapshot.rows 是本场全部板块，用来取上游给的内容 */
  async function context(row: Row, snapshot: Snapshot): Promise<ModuleContext<never, never>> {
    const base = {
      actor: snapshot.actor,
      now: clock(),
      members: async () => snapshot.members,
      // 昵称归账号服务：只在事务结束后算视图时用
      names: async (ids: string[]) =>
        new Map([...(await cards(ids))].map(([id, card]) => [id, card.displayName])),
    };
    const upstream: Partial<Resources> = {};
    for (const [slot, id] of Object.entries(row.links)) {
      const source = snapshot.rows.find((other) => other.id === id);
      const name = moduleOf(row.kind).needs[slot] as keyof Resources;
      const provide = source && moduleOf(source.kind).provide?.[name];
      if (!source || !provide) continue;
      const given = await provide({
        ...base,
        activityId: source.id,
        config: source.config as never,
        state: source.state as never,
        upstream: {},
      });
      Object.assign(upstream, { [name]: given });
    }
    return {
      ...base,
      activityId: row.id,
      config: row.config as never,
      state: row.state as never,
      upstream,
    };
  }

  async function present(row: Row, snapshot: Snapshot): Promise<ActivityView> {
    return {
      id: row.id,
      kind: row.kind,
      title: row.title,
      open: row.open,
      version: row.version,
      links: row.links,
      config: row.config,
      data: await moduleOf(row.kind).view(await context(row, snapshot)),
    } as ActivityView;
  }

  /** 事务里改完，带着当时的快照出来，再按访问者算视图 */
  async function change(
    eventId: string,
    actor: Viewer,
    members: Snapshot["members"],
    work: (tx: Transaction) => Promise<Row>,
  ) {
    const { row, snapshot } = await db.transaction(async (tx) => {
      const row = await work(tx);
      const rows = await listRows(tx, eventId);
      const snapshot = { actor, rows, members };
      return { row, snapshot };
    });
    return present(row, snapshot);
  }

  const listRows = (tx: Db | Transaction, eventId: string) =>
    tx
      .select()
      .from(activities)
      .where(eq(activities.eventId, eventId))
      .orderBy(asc(activities.createdAt), asc(activities.id));

  async function find(tx: Db | Transaction, eventId: string, id: string, lock = false) {
    const query = tx
      .select()
      .from(activities)
      .where(and(eq(activities.id, id), eq(activities.eventId, eventId)));
    const [row] = lock ? await query.for("update") : await query;
    if (!row) throw notFound();
    return row;
  }

  /** 检查接线：上游在同一场活动里，并且提供这里要的东西 */
  function wire(module: AnyModule, config: unknown, links: Record<string, string>, others: Row[]) {
    const upstream: Record<string, { kind: string; config: unknown }> = {};
    for (const [slot, id] of Object.entries(links)) {
      const wanted = module.needs[slot];
      const source = others.find((other) => other.id === id);
      if (!wanted || !source || !moduleOf(source.kind).provides.includes(wanted)) {
        throw new AppError("validation_failed", "这个板块不能这样接入");
      }
      upstream[slot] = source;
    }
    module.validate?.(config, upstream);
  }

  /** 改了上游的配置后，接着它的板块也要仍然成立（例如删掉了分场签到指向的环节） */
  function checkDownstream(rows: Row[]) {
    for (const row of rows) {
      if (Object.keys(row.links).length) wire(moduleOf(row.kind), row.config, row.links, rows);
    }
  }

  /** 附件挂在某个板块的某一项上：先确认身份，再问板块这一项能不能挂 */
  async function attachable(userId: string, eventId: string, id: string) {
    if (!files) throw new AppError("not_found", "这里不能传附件");
    const actor = await viewer(eventId, userId);
    const members = await membersOf(eventId);
    const { row, rows } = await db.transaction(async (tx) => ({
      row: await find(tx, eventId, id),
      rows: await listRows(tx, eventId),
    }));
    const module = moduleOf(row.kind);
    if (!module.attachments) throw new AppError("not_found", "这个板块不能传附件");
    const ctx = await context(row, { actor, members, rows });
    const slot = (entryId: string) => module.attachments!(ctx, entryId);
    return { files, row, actor, slot, names: ctx.names };
  }

  function writableSlot(
    slot: ReturnType<Awaited<ReturnType<typeof attachable>>["slot"]>,
    open: boolean,
    role: EventRole,
  ) {
    if (!slot) throw new AppError("not_found", "没有这一项");
    if (!slot.writable || (!open && role !== "organizer")) {
      throw new AppError("forbidden", "现在不能改这一项的附件");
    }
    return slot;
  }

  /** 这个附件在本板块里、挂着的项还在 */
  async function attached(userId: string, eventId: string, id: string, fileId: string) {
    const found = await attachable(userId, eventId, id);
    const file = (await found.files.list({ scope: id })).files.find((one) => one.id === fileId);
    if (!file || !found.slot(file.slot)) throw new AppError("not_found", "没有这个附件");
    return { ...found, file };
  }

  return {
    async fileList(userId: string, eventId: string, id: string): Promise<EntryFileList> {
      const found = await attachable(userId, eventId, id);
      const all = (await found.files.list({ scope: id })).files;
      const shown = all.filter((file) => found.slot(file.slot));
      const names = await found.names([...new Set(shown.map((file) => file.uploader_id))]);
      return {
        files: shown.map((file) => ({
          id: file.id,
          entry_id: file.slot,
          name: file.name,
          size: file.size,
          uploader_name: names.get(file.uploader_id) ?? "已注销",
          team_name: file.team_name,
          created_at: file.created_at,
          superseded: file.superseded,
          removable:
            Boolean(found.slot(file.slot)?.writable) &&
            (found.row.open || found.actor.role === "organizer"),
        })),
      };
    },

    async fileStart(
      userId: string,
      eventId: string,
      id: string,
      entryId: string,
      input: StartFileUpload,
    ) {
      const found = await attachable(userId, eventId, id);
      await assertRunning(eventId, found.actor);
      const slot = writableSlot(found.slot(entryId), found.row.open, found.actor.role);
      rejectContacts(input.name);
      return found.files.reserve({
        scope: id,
        slot: entryId,
        event_id: eventId,
        uploader_id: userId,
        team_name: slot.team_name,
        ...input,
      });
    },

    async fileComplete(userId: string, eventId: string, id: string, fileId: string) {
      const found = await attachable(userId, eventId, id);
      await found.files.complete({ scope: id, id: fileId, uploader_id: userId });
    },

    async fileLink(userId: string, eventId: string, id: string, fileId: string) {
      const found = await attached(userId, eventId, id, fileId);
      return found.files.link({ scope: id, id: fileId });
    },

    async fileRemove(userId: string, eventId: string, id: string, fileId: string) {
      const found = await attached(userId, eventId, id, fileId);
      await assertRunning(eventId, found.actor);
      writableSlot(found.slot(found.file.slot), found.row.open, found.actor.role);
      await found.files.remove({ scope: id, id: fileId });
    },

    async list(userId: string, eventId: string): Promise<ActivityList> {
      const actor = await viewer(eventId, userId);
      const members = await membersOf(eventId);
      const snapshot = { actor, members, rows: await listRows(db, eventId) };
      const items = await Promise.all(snapshot.rows.map((row) => present(row, snapshot)));
      const { role, participant, onsite } = snapshot.actor;
      return { role, participant, onsite, items };
    },

    async report(userId: string, eventId: string) {
      const actor = await manager(eventId, userId);
      const members = await membersOf(eventId);
      const snapshot = { actor, members, rows: await listRows(db, eventId) };
      const sections: ReportSection[] = [];
      const tables: ReportTable[] = [];
      const counts = new Map<string, number>();
      for (const row of snapshot.rows) {
        const module = moduleOf(row.kind);
        if (!module.report) continue;
        // 同一种板块开了几个时，表名带上序号
        const nth = (counts.get(row.kind) ?? 0) + 1;
        counts.set(row.kind, nth);
        const title = nth > 1 ? `${module.title} ${nth}` : module.title;
        const { metrics, table } = await module.report(await context(row, snapshot));
        sections.push({ title, metrics });
        if (table) tables.push({ name: title, ...table });
      }
      return { sections, tables };
    },

    async create(userId: string, eventId: string, input: CreateActivity) {
      const actor = await manager(eventId, userId);
      const members = await membersOf(eventId);
      return change(eventId, actor, members, async (tx) => {
        await lockEvent(tx, eventId);
        const existing = await listRows(tx, eventId);
        if (existing.length >= ACTIVITY_LIMIT) {
          throw new AppError("conflict", `一场活动最多开 ${ACTIVITY_LIMIT} 个板块`);
        }
        const module = moduleOf(input.kind);
        const config = parse(module.config, input.config ?? module.defaultConfig());
        const links = input.links ?? {};
        wire(module, config, links, existing);
        const [row] = await tx
          .insert(activities)
          .values({
            eventId,
            kind: module.kind,
            kindVersion: module.version,
            title: input.title ?? module.title,
            config,
            links,
            state: module.initialState(),
          })
          .returning();
        return row!;
      });
    },

    async update(userId: string, eventId: string, id: string, input: UpdateActivity) {
      const actor = await manager(eventId, userId);
      const members = await membersOf(eventId);
      return change(eventId, actor, members, async (tx) => {
        await lockEvent(tx, eventId);
        const current = await find(tx, eventId, id, true);
        if (current.version !== input.version) {
          throw new AppError("conflict", "这个板块刚被改过，请刷新后再试");
        }
        const module = moduleOf(current.kind);
        const config =
          input.config === undefined ? current.config : parse(module.config, input.config);
        const links = input.links ?? current.links;
        const relinked = JSON.stringify(links) !== JSON.stringify(current.links);
        if (relinked && module.linksLocked?.(current.state)) {
          throw new AppError("conflict", "里面已经有内容了，不能再换接入的板块");
        }
        module.checkChange?.(current.state, current.config, config);
        const next = {
          ...current,
          title: input.title ?? current.title,
          open: input.open ?? current.open,
          config,
          links,
          version: current.version + 1,
        };
        const rows = (await listRows(tx, eventId)).map((row) => (row.id === id ? next : row));
        wire(module, config, links, rows);
        checkDownstream(rows);
        await tx
          .update(activities)
          .set({
            title: next.title,
            open: next.open,
            config,
            links,
            version: next.version,
            updatedAt: clock(),
          })
          .where(eq(activities.id, id));
        return next;
      });
    },

    async remove(userId: string, eventId: string, id: string) {
      await manager(eventId, userId);
      await db.transaction(async (tx) => {
        await lockEvent(tx, eventId);
        await find(tx, eventId, id, true);
        const user = (await listRows(tx, eventId)).find((row) =>
          Object.values(row.links).includes(id),
        );
        if (user) throw new AppError("conflict", `“${user.title}”接着这个板块，先断开再删`);
        await tx.delete(activities).where(eq(activities.id, id));
      });
      // 板块没了，附件跟着删。删不掉只记日志：没有板块就拿不到下载地址
      await files?.removeScope({ scope: id }).catch((error: unknown) => {
        log("warn", "板块附件没有删掉", { activity: id, error });
      });
    },

    async act(userId: string, eventId: string, id: string, request: ActivityAction) {
      const actor = await viewer(eventId, userId);
      const members = await membersOf(eventId);
      // 板块种类不会变，事务外先看一眼这个操作结束后还开不开
      const kind = (await find(db, eventId, id)).kind;
      if (!moduleOf(kind).actions[request.action]?.afterEnd) await assertRunning(eventId, actor);
      return change(eventId, actor, members, async (tx) => {
        const row = await find(tx, eventId, id, true);
        const actions = moduleOf(row.kind).actions;
        const action = Object.hasOwn(actions, request.action) ? actions[request.action] : undefined;
        if (!action) throw new AppError("not_found", "没有这个操作");
        if (!permits(action, actor)) {
          throw new AppError("forbidden", "你不能做这个操作");
        }
        const [done] = await tx
          .select({ id: activityActions.id })
          .from(activityActions)
          .where(
            and(
              eq(activityActions.activityId, id),
              eq(activityActions.actorId, userId),
              eq(activityActions.requestId, request.request_id),
            ),
          );
        if (done) return row;
        // 关闭后成员不能再操作；主办方仍可补录
        if (!row.open && actor.role !== "organizer" && !(action.onsite && actor.onsite)) {
          throw new AppError("conflict", `“${row.title}”已经关闭了`);
        }
        const input = parse(action.input, request.input ?? {});
        const snapshot = { actor, rows: await listRows(tx, eventId), members };
        const state = await action.apply(await context(row, snapshot), input as never);
        await tx.insert(activityActions).values({
          activityId: id,
          actorId: userId,
          action: request.action,
          input: input as Record<string, unknown>,
          requestId: request.request_id,
        });
        if (state === row.state) return row;
        // version 只随主办方改配置而变：成员操作不应让主办方的编辑撞版本
        await tx.update(activities).set({ state, updatedAt: clock() }).where(eq(activities.id, id));
        return { ...row, state };
      });
    },

    async query(userId: string, eventId: string, id: string, name: string) {
      const actor = await viewer(eventId, userId);
      const members = await membersOf(eventId);
      const { row, snapshot } = await db.transaction(async (tx) => {
        const row = await find(tx, eventId, id);
        return { row, snapshot: { actor, members, rows: await listRows(tx, eventId) } };
      });
      const queries = moduleOf(row.kind).queries ?? {};
      const query = Object.hasOwn(queries, name) ? queries[name] : undefined;
      if (!query) throw new AppError("not_found", "没有这个查询");
      if (!permits(query, snapshot.actor)) {
        throw new AppError("forbidden", "你不能查看这个");
      }
      return query.run(await context(row, snapshot));
    },
  };
}

/** 账号注销：删掉这个人在各模块里的数据和操作记录 */
export async function eraseActivityData(
  db: Pick<Db, "select" | "delete" | "update">,
  userId: string,
) {
  await db
    .delete(activityActions)
    .where(
      sql`${activityActions.actorId} = ${userId} or ${activityActions.input}->>'user_id' = ${userId}`,
    );
  const rows = await db
    .select()
    .from(activities)
    .where(
      sql`strpos(${activities.state}::text, ${userId}) > 0 or strpos(${activities.config}::text, ${userId}) > 0`,
    )
    .for("update");
  for (const row of rows) {
    const module = moduleOf(row.kind);
    await db
      .update(activities)
      .set({
        state: module.forget(row.state, userId),
        config: module.forgetConfig?.(row.config, userId) ?? row.config,
      })
      .where(eq(activities.id, row.id));
  }
}

/** 活动删掉了（只有草稿能删）：它的板块一起清掉 */
export async function removeEventActivities(db: Pick<Db, "delete">, eventId: string) {
  // 动作记录随板块级联删除
  await db.delete(activities).where(eq(activities.eventId, eventId));
}
