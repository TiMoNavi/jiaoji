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
  type EventRole,
  type UpdateActivity,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, asc, eq, sql } from "drizzle-orm";
import { activities, activityActions, eventMembers, events } from "../db";
import type { AnyModule, ModuleContext } from "./framework";
import { MODULES } from "./registry";

type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Row = typeof activities.$inferSelect;
type Viewer = { userId: string; role: EventRole };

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

export function createActivityService(db: Db, clock: () => Date = () => new Date()) {
  /** 不是本场的人，一律当作活动不存在 */
  async function viewer(tx: Db | Transaction, eventId: string, userId: string): Promise<Viewer> {
    const [row] = await tx
      .select({ role: eventMembers.role, state: eventMembers.state, status: events.status })
      .from(eventMembers)
      .innerJoin(events, eq(events.id, eventMembers.eventId))
      .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, userId)));
    const organizer = row?.role === "organizer";
    if (!row || (!organizer && (row.state !== "active" || row.status !== "published"))) {
      throw new AppError("not_found", "活动不存在");
    }
    return { userId, role: organizer ? "organizer" : "member" };
  }

  async function organizer(tx: Transaction, eventId: string, userId: string) {
    // 锁住活动：同一场的板块增删改排队，数量上限和接线检查才作数
    await tx.select({ id: events.id }).from(events).where(eq(events.id, eventId)).for("update");
    const who = await viewer(tx, eventId, userId);
    if (who.role !== "organizer") throw new AppError("forbidden", "只有主办方能做这个操作");
    return who;
  }

  function context(tx: Db | Transaction, row: Row, actor: Viewer): ModuleContext<never, never> {
    let cached: Promise<Map<string, EventRole>> | undefined;
    return {
      activityId: row.id,
      config: row.config as never,
      state: row.state as never,
      actor,
      now: clock(),
      members: () =>
        (cached ??= tx
          .select({ userId: eventMembers.userId, role: eventMembers.role })
          .from(eventMembers)
          .where(and(eq(eventMembers.eventId, row.eventId), eq(eventMembers.state, "active")))
          .then((rows) => new Map(rows.map((m) => [m.userId, m.role as EventRole])))),
    };
  }

  async function present(tx: Db | Transaction, row: Row, actor: Viewer): Promise<ActivityView> {
    return {
      id: row.id,
      kind: row.kind,
      title: row.title,
      open: row.open,
      version: row.version,
      links: row.links,
      config: row.config,
      data: await moduleOf(row.kind).view(context(tx, row, actor)),
    } as ActivityView;
  }

  const listRows = (tx: Db | Transaction, eventId: string) =>
    tx
      .select()
      .from(activities)
      .where(eq(activities.eventId, eventId))
      .orderBy(asc(activities.createdAt), asc(activities.id));

  async function find(tx: Transaction, eventId: string, id: string, lock = false) {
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

  return {
    async list(userId: string, eventId: string): Promise<ActivityList> {
      return db.transaction(async (tx) => {
        const actor = await viewer(tx, eventId, userId);
        const items = [];
        for (const row of await listRows(tx, eventId)) items.push(await present(tx, row, actor));
        return { role: actor.role, items };
      });
    },

    async create(userId: string, eventId: string, input: CreateActivity) {
      return db.transaction(async (tx) => {
        const actor = await organizer(tx, eventId, userId);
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
        return present(tx, row!, actor);
      });
    },

    async update(userId: string, eventId: string, id: string, input: UpdateActivity) {
      return db.transaction(async (tx) => {
        const actor = await organizer(tx, eventId, userId);
        const current = await find(tx, eventId, id, true);
        if (current.version !== input.version) {
          throw new AppError("conflict", "这个板块刚被改过，请刷新后再试");
        }
        const module = moduleOf(current.kind);
        const config =
          input.config === undefined ? current.config : parse(module.config, input.config);
        const links = input.links ?? current.links;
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
        return present(tx, next, actor);
      });
    },

    async remove(userId: string, eventId: string, id: string) {
      await db.transaction(async (tx) => {
        await organizer(tx, eventId, userId);
        await find(tx, eventId, id, true);
        const user = (await listRows(tx, eventId)).find((row) =>
          Object.values(row.links).includes(id),
        );
        if (user) throw new AppError("conflict", `“${user.title}”接着这个板块，先断开再删`);
        await tx.delete(activities).where(eq(activities.id, id));
      });
    },

    async act(userId: string, eventId: string, id: string, request: ActivityAction) {
      return db.transaction(async (tx) => {
        const actor = await viewer(tx, eventId, userId);
        const row = await find(tx, eventId, id, true);
        const actions = moduleOf(row.kind).actions;
        const action = Object.hasOwn(actions, request.action) ? actions[request.action] : undefined;
        if (!action) throw new AppError("not_found", "没有这个操作");
        if (!action.roles.includes(actor.role)) {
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
        if (done) return present(tx, row, actor);
        // 关闭后成员不能再操作；主办方仍可补录
        if (!row.open && actor.role !== "organizer") {
          throw new AppError("conflict", `“${row.title}”已经关闭了`);
        }
        const input = parse(action.input, request.input ?? {});
        const state = await action.apply(context(tx, row, actor), input as never);
        await tx.insert(activityActions).values({
          activityId: id,
          actorId: userId,
          action: request.action,
          input: input as Record<string, unknown>,
          requestId: request.request_id,
        });
        if (state === row.state) return present(tx, row, actor);
        // version 只随主办方改配置而变：成员操作不应让主办方的编辑撞版本
        await tx.update(activities).set({ state, updatedAt: clock() }).where(eq(activities.id, id));
        return present(tx, { ...row, state }, actor);
      });
    },

    async query(userId: string, eventId: string, id: string, name: string) {
      return db.transaction(async (tx) => {
        const actor = await viewer(tx, eventId, userId);
        const row = await find(tx, eventId, id);
        const queries = moduleOf(row.kind).queries ?? {};
        const query = Object.hasOwn(queries, name) ? queries[name] : undefined;
        if (!query) throw new AppError("not_found", "没有这个查询");
        if (!query.roles.includes(actor.role)) throw new AppError("forbidden", "你不能查看这个");
        return query.run(context(tx, row, actor));
      });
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
    .where(sql`strpos(${activities.state}::text, ${userId}) > 0`)
    .for("update");
  for (const row of rows) {
    await db
      .update(activities)
      .set({ state: moduleOf(row.kind).forget(row.state, userId) })
      .where(eq(activities.id, row.id));
  }
}
