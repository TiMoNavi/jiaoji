import { AppError } from "@jiaoji/server";
import type { RecordData, RecordField, PublicRecord } from "@jiaoji/schema";
import { isUpcoming } from "../opening";
import { activeRows, fieldsFor, type Context, type Description, type Submission } from "./model";
import { accepting, canAdd } from "./actions";
import { validateImage } from "./image";

function permitted({ open, config, now, admissions, actor }: Context) {
  return !!admissions.get(actor.userId) && open && !isUpcoming(config, now);
}

function publicRow(row: Submission, owner: string, hideValues = false): PublicRecord {
  return { id: row.id, values: hideValues ? {} : row.values, mine: owner === row.author };
}

export function tally(rows: Submission[], options: readonly string[]) {
  const totals = new Map(options.map((choice) => [choice, 0]));
  for (const { values } of rows) {
    const choice = values.choice;
    if (typeof choice === "string" && totals.has(choice))
      totals.set(choice, totals.get(choice)! + 1);
  }
  return Object.fromEntries(totals);
}

export function answered(rows: Submission[], field: RecordField) {
  return rows.filter((row) => Object.hasOwn(row.values, field.id)).length;
}

export function recordsView(description: Description, context: Context): RecordData {
  const { actor, state, config, admissions } = context;
  const collection = description.collection;
  const rows = activeRows(state, admissions);
  const manager = actor.role === "organizer" && !actor.purpose;
  if (!permitted(context))
    return manager && admissions.has(actor.userId)
      ? { mine: [], count: rows.length, sealed: state.sealed }
      : { mine: [] };
  const readable = collection.cardinality === "none";
  if (actor.purpose) {
    if (readable) return { mine: [], content: { body: config.body } };
    const totals = collection.fields === "options" ? tally(rows, config.options ?? []) : undefined;
    return { mine: [], count: rows.length, totals };
  }
  const writable = !readable && accepting(context);
  const owner = actor.userId;
  const mine = rows
    .filter((row) => row.author === owner)
    .map((row) => publicRow(row, owner, collection.visibility === "totals"));
  const data: RecordData = {
    mine,
    count: rows.length,
    ...(manager ? { sealed: state.sealed } : {}),
    content: {
      body: config.body,
      capacity: config.capacity,
      questions: fieldsFor(collection, config),
      options: config.options,
    },
    has_image: !!config.image && accepting(context),
    can_submit: writable && canAdd(description, config, rows.length, mine.length),
    can_withdraw: writable && !!mine.length,
  };
  if (collection.visibility === "members" && !readable)
    data.items = rows.map((row) => publicRow(row, owner));
  if (collection.fields === "options") data.totals = tally(rows, config.options ?? []);
  return data;
}

export function imageOf(context: Context, preview = false) {
  const { actor, config, admissions } = context;
  const allowed = preview ? actor.role === "organizer" : permitted(context) && accepting(context);
  if (!allowed || !admissions.has(actor.userId) || actor.purpose || !config.image)
    throw new AppError("not_found", "这张图片暂时不可见，请返回活动查看");
  validateImage(config.image);
  return { image: config.image };
}
