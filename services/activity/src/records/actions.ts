import { randomUUID } from "node:crypto";
import { Uuid, type FieldAnswers, type RecordConfig, type RecordField } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { z } from "zod";
import type { ActivityModule } from "../framework";
import { assertOpened } from "../opening";
import {
  activeRows,
  fieldsFor,
  validateText,
  type Context,
  type Description,
  type State,
} from "./model";

const version = z.int().nonnegative();
const value = z.string().trim().max(500);
const values = z.record(
  z.string().regex(/^[a-z][a-z0-9_]{0,29}$/),
  z.union([value, z.array(value).max(20)]),
);
const submit = z.strictObject({ version, values });
const withdraw = z.strictObject({ version, id: Uuid });

function invalid(field: RecordField): never {
  throw new AppError("validation_failed", "请检查「" + field.label + "」的填写内容");
}

function answer(field: RecordField, input?: string | string[]) {
  if (input === undefined || input === "" || (Array.isArray(input) && !input.length)) {
    if (field.required) invalid(field);
    return;
  }
  if (field.type === "multiple") {
    if (!Array.isArray(input) || !field.choices) return invalid(field);
    const selected = field.choices.filter((choice) => input.includes(choice));
    if (selected.length !== input.length) invalid(field);
    return selected;
  }
  if (typeof input !== "string") return invalid(field);
  if (field.type === "single" && !field.choices?.includes(input)) invalid(field);
  if (field.type === "short" && input.length > 120) invalid(field);
  validateText(input);
  return input;
}

export function answersFor(fields: RecordField[], input: FieldAnswers) {
  const keys = new Set(fields.map((field) => field.id));
  if (Object.keys(input).some((key) => !keys.has(key)))
    throw new AppError("validation_failed", "题目已变化，请刷新后重新填写");
  const result: FieldAnswers = {};
  for (const field of fields) {
    const next = answer(field, input[field.id]);
    if (next !== undefined) result[field.id] = next;
  }
  if (!Object.keys(result).length) throw new AppError("validation_failed", "请至少填写一项内容");
  return result;
}

export function accepting(context: Context) {
  const until = context.config.closes_at;
  return !until || context.now.getTime() < Date.parse(until);
}

function check(context: Context, request: { version: number }) {
  if (!context.admissions.get(context.actor.userId))
    throw new AppError("forbidden", "本次入场已变化，请刷新后重试");
  if (request.version !== context.version)
    throw new AppError("conflict", "主办方修改了设置，请刷新后重新核对");
  assertOpened(context, "这项活动");
  if (!accepting(context)) throw new AppError("conflict", "本次提交已截止，请联系主办方");
}

export function canAdd(
  description: Description,
  config: RecordConfig,
  total: number,
  mine: number,
) {
  const { cardinality } = description.collection;
  return (
    cardinality !== "none" && total < (config.capacity ?? 5000) && (cardinality === "many" || !mine)
  );
}

function enter(description: Description, context: Context, input: FieldAnswers) {
  const { state, actor, config, admissions } = context;
  const author = actor.userId;
  const admission = admissions.get(author)!;
  const fields = fieldsFor(description.collection, config);
  const values = answersFor(fields, input);
  const rows = activeRows(state, admissions);
  const mine = rows.filter((row) => row.author === author);
  // 页面重试可能已换请求号。多条登记也不能因重复点击而占用两份相同的名额。
  if (
    mine.some((row) =>
      fields.every(({ id }) => JSON.stringify(values[id]) === JSON.stringify(row.values[id])),
    )
  )
    return state;
  if (mine.length && description.collection.cardinality === "one")
    throw new AppError("conflict", "你已提交过，请先撤回再填写");
  if (!canAdd(description, config, rows.length, mine.length))
    throw new AppError("conflict", "名额已满，请等有人撤回后再试");
  const next = { id: randomUUID(), author, admission, values };
  return { sealed: true, rows: [...state.rows, next] };
}

function remove(context: Context, { id }: z.infer<typeof withdraw>) {
  const { state, actor, admissions } = context;
  const current = activeRows(state, admissions).find((row) => row.id === id);
  if (!current || current.author !== actor.userId)
    throw new AppError("not_found", "没有这份可撤回的记录，请刷新后再试");
  return { ...state, rows: state.rows.filter((row) => row !== current) };
}

export function actionsFor(
  description: Description,
): ActivityModule<RecordConfig, State>["actions"] {
  if (description.collection.cardinality === "none") return {};
  const policy = {
    bindReceipt: true,
    whenClosed: "nobody" as const,
    afterEnd: false,
    checkAvailability: check,
  };
  return {
    submit: {
      ...policy,
      roles: ["member", "organizer"],
      input: submit,
      apply(context, input: z.infer<typeof submit>) {
        return enter(description, context, input.values);
      },
    },
    withdraw: { ...policy, roles: ["member", "organizer"], input: withdraw, apply: remove },
  };
}
