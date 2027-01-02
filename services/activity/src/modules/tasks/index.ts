/**
 * 打卡任务：主办方发任务，参与者完成后集章。完成方式三种：本人点完成、输入现场公布的口令、现场人员确认。
 * 口令由模块密钥算出来，不放在配置里（配置本场成员都看得到）。
 */
import { blockDefinition, TasksConfig, Uuid, type TaskItem, type TasksData } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { projectTasks } from "./assistant";
import { copyLabel, previous } from "../../copy/labels";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { taskCards } from "../../cards/modules/tasks";
import { confirmed } from "../../attendance/ledger";
import type { ActivityModule, ModuleContext } from "../../framework";
import { rejectContacts } from "../../text";
import { assertOpened, isUpcoming, openingChanged } from "../../opening";

interface Completion {
  at: string;
  verify: TaskItem["verify"];
  admissionId?: string;
  previous?: Pick<Completion, "at" | "verify">;
}

interface State {
  secret: string;
  /** 旧记录只有完成时间，新记录绑定当次入场和验证方式。 */
  done: Record<string, Record<string, string | Completion>>;
}

export type TaskState = State;

/** 去掉了容易看混的 0 O 1 I L */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

const codeOf = (secret: string, taskId: string) =>
  [...createHmac("sha256", secret).update(taskId).digest().subarray(0, 6)]
    .map((byte) => ALPHABET[byte % ALPHABET.length])
    .join("");

function taskOf(config: TasksConfig, id: string): TaskItem {
  const task = config.tasks.find((item) => item.id === id);
  if (!task) throw new AppError("not_found", "没有这个任务");
  return task;
}

type Context = ModuleContext<TasksConfig, State>;

function completed(
  { config, state, admissions }: Context,
  userId: string,
  scope: "current" | "history" = "current",
): Record<string, string> {
  const done: Record<string, string> = {};
  for (const task of config.tasks) {
    const recorded = state.done[userId]?.[task.id];
    if (!recorded) continue;
    const entry: Completion =
      typeof recorded === "string" ? { at: recorded, verify: task.verify } : recorded;
    if (entry.verify !== task.verify) continue;
    const original = scope === "history" && !entry.admissionId;
    if (original || confirmed(entry, admissions.get(userId))) done[task.id] = entry.at;
  }
  return done;
}

function originalCompletion(entry: string | Completion | undefined, task: TaskItem) {
  if (!entry) return undefined;
  if (typeof entry === "string") return { at: entry, verify: task.verify };
  return entry.admissionId ? entry.previous : { at: entry.at, verify: entry.verify };
}

function record(
  { state, now, admissions }: Context,
  userId: string,
  task: TaskItem,
  finished: boolean,
): State {
  const entries = { ...state.done[userId] };
  if (finished) {
    const previous = originalCompletion(entries[task.id], task);
    entries[task.id] = {
      ...(previous ? { previous } : {}),
      at: now.toISOString(),
      verify: task.verify,
      admissionId: admissions.get(userId),
    };
  } else {
    delete entries[task.id];
  }
  const done = { ...state.done };
  if (Object.keys(entries).length) done[userId] = entries;
  else delete done[userId];
  return { ...state, done };
}

function ended({ config, now }: Context) {
  return config.closes_at !== null && Date.parse(config.closes_at) <= now.getTime();
}

function assertOpen(context: Context) {
  if (!context.open) throw new AppError("conflict", "打卡已关闭，请联系主办方");
  if (ended(context)) throw new AppError("conflict", "打卡已截止，需要补录请联系主办方");
}

async function requireMember(context: Context, userId: string) {
  if ((await context.members()).get(userId) !== "member") {
    throw new AppError("not_found", "这位成员不在活动中");
  }
  if (!context.admissions.has(userId)) {
    throw new AppError("conflict", "暂时无法核对入场记录，请刷新后再试");
  }
}

function activeProgress(
  context: Context,
  people: ReadonlyMap<string, string>,
  scope: "current" | "history",
) {
  return Object.keys(context.state.done)
    .filter((userId) => people.get(userId) === "member")
    .map((userId) => ({ user_id: userId, done: Object.keys(completed(context, userId, scope)) }))
    .filter((item) => item.done.length > 0);
}

const complete = z.object({ task_id: Uuid, code: z.string().trim().max(12).optional() });
const mark = z.object({ user_id: Uuid, task_id: Uuid, done: z.boolean() });

const details = blockDefinition("tasks");
const tasks: ActivityModule<TasksConfig, State> = {
  kind: "tasks",
  cards: taskCards,
  assistantData: projectTasks,
  setupIssues({ row }) {
    return TasksConfig.parse(row.config).tasks.length
      ? []
      : [{ field: "tasks", action: "请添加至少一个打卡任务" }];
  },
  copySettings(value) {
    return {
      tasks: previous(TasksConfig, value).tasks.map(({ title, verify }, index) => ({
        id: randomUUID(),
        title: copyLabel(title, "任务 " + (index + 1)),
        verify,
        description: "",
      })),
      closes_at: null,
    };
  },
  version: details.version,
  title: details.title,
  provides: [...details.provides],
  needs: { ...details.needs },
  config: TasksConfig,
  defaultConfig: () => ({ tasks: [], closes_at: null }),
  initialState: () => ({ secret: randomBytes(32).toString("base64url"), done: {} }),
  validate(config) {
    if (new Set(config.tasks.map((task) => task.id)).size !== config.tasks.length) {
      throw new AppError("validation_failed", "任务不能重复");
    }
    rejectContacts(...config.tasks.flatMap((task) => [task.title, task.description]));
  },
  onEdit({ state, before, after }) {
    // 旧版只存完成时间。任务改验证方式或移除前，记住原方式，避免旧打卡充当新凭据。
    const next = new Map(after.config.tasks.map(({ id, verify }) => [id, verify]));
    const current = openingChanged(before.config.opens_at, after.config.opens_at)
      ? { ...state, secret: randomBytes(32).toString("base64url") }
      : state;
    const changed = before.config.tasks.filter(({ id, verify }) => verify !== next.get(id));
    if (!changed.length) return { state: current };
    const done = { ...state.done };
    for (const [userId, entries] of Object.entries(state.done)) {
      const updated = { ...entries };
      for (const { id, verify } of changed) {
        const at = entries[id];
        if (typeof at === "string") updated[id] = { at, verify };
      }
      done[userId] = updated;
    }
    return { state: { ...current, done } };
  },
  actions: {
    complete: {
      input: complete,
      roles: ["member"],
      afterEnd: false,
      whenClosed: "nobody",
      checkAvailability(context) {
        assertOpened(context, "打卡");
        assertOpen(context);
      },
      async apply(context: Context, { task_id, code }: z.infer<typeof complete>) {
        const task = taskOf(context.config, task_id);
        const { userId } = context.actor;
        await requireMember(context, userId);
        if (task.verify === "organizer")
          throw new AppError("forbidden", "请找现场人员确认这个任务");
        if (completed(context, userId)[task_id]) return context.state;
        if (
          task.verify === "code" &&
          code?.toUpperCase() !== codeOf(context.state.secret, task_id)
        ) {
          throw new AppError("validation_failed", "口令不对，请核对现场口令");
        }
        return record(context, userId, task, true);
      },
    },
    mark: {
      input: mark,
      roles: ["organizer"],
      onsite: true,
      checkAvailability(context, { done, user_id, task_id }: z.infer<typeof mark>, replaying) {
        const correction = !done && (replaying || completed(context, user_id)[task_id]);
        if (!correction) assertOpened(context, "打卡");
      },
      async apply(context: Context, { user_id, task_id, done }: z.infer<typeof mark>) {
        const task = taskOf(context.config, task_id);
        if (context.actor.role !== "organizer") assertOpen(context);
        if (context.actor.userId === user_id)
          throw new AppError("forbidden", "请其他现场人员确认你的任务");
        await requireMember(context, user_id);
        if (Boolean(completed(context, user_id)[task_id]) === done) return context.state;
        return record(context, user_id, task, done);
      },
    },
  },
  queries: {
    people: {
      targetsOf: "mark",
      includeSelf: false,
      checkAvailability(context) {
        assertOpened(context, "打卡");
        if (context.actor.role !== "organizer") assertOpen(context);
        if (!context.config.tasks.length) {
          throw new AppError("conflict", "暂时没有可确认的任务，请联系主办方");
        }
      },
    },
  },
  async report(context) {
    const { config, members, names } = context;
    const people = [...(await members())].filter(([, role]) => role === "member");
    const rows = people
      .map(([id]) => ({ id, done: Object.keys(completed(context, id)).length }))
      .filter((row) => row.done > 0)
      .sort((a, b) => b.done - a.done);
    const cards = await names(rows.map((row) => row.id));
    const total = config.tasks.length;
    return {
      metrics: [
        { label: "做过任务的人", value: `${rows.length} / ${people.length}` },
        { label: "全部完成", value: String(rows.filter((row) => row.done === total).length) },
      ],
      table: {
        columns: [...details.columns],
        rows: rows.map((row) => [cards.get(row.id) ?? "已注销", String(row.done)]),
      },
    };
  },
  async view(context): Promise<TasksData> {
    const { state, config, actor, names, members } = context;
    const mine = { done: completed(context, actor.userId, "history") };
    if (!actor.onsite) return mine;
    const progress = activeProgress(context, await members(), "history");
    const cards = await names(progress.map((row) => row.user_id));
    const codeTasks = config.tasks.filter((task) => task.verify === "code");
    return {
      ...mine,
      ...(context.open && !isUpcoming(config, context.now) && !ended(context)
        ? {
            codes: Object.fromEntries(
              codeTasks.map((task) => [task.id, codeOf(state.secret, task.id)]),
            ),
          }
        : {}),
      progress: progress.map((row) => ({ ...row, name: cards.get(row.user_id) ?? "已注销" })),
    };
  },
  provide: {
    async completions(context) {
      if (isUpcoming(context.config, context.now)) return [];
      const progress = activeProgress(context, await context.members(), "current");
      return progress.map(({ user_id, done }) => ({ user_id, done: done.length }));
    },
  },
  forget(state, userId) {
    const { [userId]: _removed, ...done } = state.done;
    return { ...state, done };
  },
};

export default tasks;
