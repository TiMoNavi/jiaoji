/**
 * 打卡任务：主办方发任务，参与者完成后集章。完成方式三种：本人点完成、输入现场公布的口令、主办方确认。
 * 口令由模块密钥算出来，不放在配置里（配置本场成员都看得到）。
 */
import { TasksConfig, Uuid, type TaskItem, type TasksData } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { createHmac, randomBytes } from "node:crypto";
import { z } from "zod";
import type { ActivityModule, ModuleContext } from "./framework";
import { assertBefore, rejectContacts } from "./text";

interface State {
  secret: string;
  /** 成员 → 任务 → 完成时间 */
  done: Record<string, Record<string, string>>;
}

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

/** 删掉了的任务不再计数 */
const doneOf = (config: TasksConfig, state: State, userId: string) =>
  config.tasks.filter((task) => state.done[userId]?.[task.id]).map((task) => task.id);

function record(state: State, userId: string, taskId: string, at: string | null): State {
  const { [taskId]: _old, ...rest } = state.done[userId] ?? {};
  const mine = at ? { ...rest, [taskId]: at } : rest;
  return { ...state, done: { ...state.done, [userId]: mine } };
}

const complete = z.object({ task_id: Uuid, code: z.string().trim().max(12).optional() });
const mark = z.object({ user_id: Uuid, task_id: Uuid, done: z.boolean() });

export const tasks: ActivityModule<TasksConfig, State> = {
  kind: "tasks",
  version: 1,
  title: "打卡任务",
  provides: ["completions"],
  needs: {},
  config: TasksConfig,
  defaultConfig: () => ({ tasks: [], closes_at: null }),
  initialState: () => ({ secret: randomBytes(32).toString("base64url"), done: {} }),
  validate(config) {
    if (new Set(config.tasks.map((task) => task.id)).size !== config.tasks.length) {
      throw new AppError("validation_failed", "任务不能重复");
    }
    rejectContacts(...config.tasks.flatMap((task) => [task.title, task.description]));
  },
  actions: {
    complete: {
      input: complete,
      roles: ["member"],
      apply(
        { state, config, actor, now }: ModuleContext<TasksConfig, State>,
        { task_id, code }: z.infer<typeof complete>,
      ) {
        const task = taskOf(config, task_id);
        if (state.done[actor.userId]?.[task_id]) return state;
        assertBefore(config.closes_at, now, "打卡");
        if (task.verify === "organizer") {
          throw new AppError("forbidden", "这个任务要找主办方确认");
        }
        if (task.verify === "code" && code?.toUpperCase() !== codeOf(state.secret, task_id)) {
          throw new AppError("validation_failed", "口令不对");
        }
        return record(state, actor.userId, task_id, now.toISOString());
      },
    },
    mark: {
      input: mark,
      roles: ["organizer"],
      onsite: true,
      async apply(
        { state, config, now, members }: ModuleContext<TasksConfig, State>,
        input: z.infer<typeof mark>,
      ) {
        taskOf(config, input.task_id);
        if (Boolean(state.done[input.user_id]?.[input.task_id]) === input.done) return state;
        if (input.done && (await members()).get(input.user_id) !== "member") {
          throw new AppError("not_found", "这位成员不在活动中");
        }
        const at = input.done ? now.toISOString() : null;
        return record(state, input.user_id, input.task_id, at);
      },
    },
  },
  async report({ state, config, members, names }) {
    const people = [...(await members())].filter(([, role]) => role === "member");
    const rows = people
      .map(([id]) => ({ id, done: doneOf(config, state, id).length }))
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
        columns: ["姓名", "完成任务数"],
        rows: rows.map((row) => [cards.get(row.id) ?? "已注销", String(row.done)]),
      },
    };
  },
  async view({ state, config, actor, members, names }): Promise<TasksData> {
    const mine = { done: state.done[actor.userId] ?? {} };
    if (!actor.onsite) return mine;
    const present = await members();
    const active = Object.keys(state.done).filter(
      (userId) => present.get(userId) === "member" && doneOf(config, state, userId).length,
    );
    const cards = await names(active);
    return {
      ...mine,
      codes: Object.fromEntries(
        config.tasks
          .filter((task) => task.verify === "code")
          .map((task) => [task.id, codeOf(state.secret, task.id)]),
      ),
      progress: active.map((userId) => ({
        user_id: userId,
        name: cards.get(userId) ?? "已注销",
        done: doneOf(config, state, userId),
      })),
    };
  },
  provide: {
    async completions({ state, config }) {
      return Object.keys(state.done).map((userId) => ({
        user_id: userId,
        done: doneOf(config, state, userId).length,
      }));
    },
  },
  forget(state, userId) {
    const { [userId]: _removed, ...done } = state.done;
    return { ...state, done };
  },
};
