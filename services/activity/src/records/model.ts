import { AppError } from "@jiaoji/server";
import type {
  BlockDescription,
  CollectionDescription,
  FieldAnswers,
  RecordConfig,
  RecordField,
  RecordKind,
} from "@jiaoji/schema";
import type { ModuleContext } from "../framework";
import { rejectContacts } from "../text";
import { validateImage } from "./image";

export type Description = BlockDescription & {
  kind: RecordKind;
  collection: CollectionDescription;
};
export type Submission = { id: string; author: string; admission: string; values: FieldAnswers };
export type State = { rows: Submission[]; sealed: boolean };
export type Context = ModuleContext<RecordConfig, State>;

export function activeRows(state: State, admissions: ReadonlyMap<string, string>) {
  return state.rows.filter((row) => row.admission && row.admission === admissions.get(row.author));
}

export function fieldsFor(rule: CollectionDescription, config: RecordConfig): RecordField[] {
  if (rule.fields === "questions") return config.questions ?? [];
  if (rule.fields === "options")
    return [
      {
        id: "choice",
        type: "single",
        label: "请选择一项",
        required: true,
        choices: config.options ?? [],
      },
    ];
  return rule.fields.map((field) => ({ ...field, choices: field.choices?.slice() }));
}

// 自由文本不承担联系渠道或用户编号的传递，公开展示和匿名汇总采用同一约束。
export function validateText(value: string) {
  const normalized = value.normalize("NFKC").replace(/\p{Cf}/gu, "");
  if (/\b[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}\b/i.test(normalized) || value.includes("\u0000"))
    throw new AppError("validation_failed", "请删除内部编号或无效字符后再试");
  rejectContacts(normalized);
}

export function validateSettings(description: Description, config: RecordConfig) {
  const allowed = new Set([
    "icon",
    "opens_at",
    "closes_at",
    ...description.settings.map((f) => f.key),
  ]);
  const { fields } = description.collection;
  if (typeof fields === "string") allowed.add(fields);
  if (description.notifications.includes("activity_update")) allowed.add("notify");
  if (Object.keys(config).some((key) => !allowed.has(key)))
    throw new AppError("validation_failed", "保存项与本页设置不符，请刷新后重试");
  if (config.image !== undefined) validateImage(config.image);
  if (config.body) validateText(config.body);
  const questions = fieldsFor(description.collection, config);
  if (new Set(questions.map((q) => q.label.trim())).size !== questions.length)
    throw new AppError("validation_failed", "题目不能重名，请改用不同的标题");
  for (const question of questions) {
    validateText(question.label);
    question.choices?.forEach(validateText);
  }
}

export function missing(description: Description, config: RecordConfig) {
  const { cardinality, fields } = description.collection;
  if (cardinality === "none" && !config.body && !config.image) return "请先填写正文或选择一张图片";
  if (fields === "questions" && !config.questions?.length) return "请先添加一道题目";
  if (fields === "options" && (config.options?.length ?? 0) < 2)
    return "请先填写至少两个不同的选项";
  if (!config.body && description.settings.some((field) => field.key === "body" && field.required))
    return "请先填写正文";
}

// JSONB 可以重排键，按题目的实际语义比较。改名、时段和通知不会改变答案的含义。
function contents(config: RecordConfig) {
  const questions = config.questions?.map((q) => [q.id, q.label, q.type, !!q.required, q.choices]);
  return JSON.stringify([config.body || "", config.image, config.options, questions]);
}

export function checkChange(
  state: State,
  before: RecordConfig,
  after: RecordConfig,
  members: Pick<Context, "admissions">,
) {
  if (state.sealed && contents(before) !== contents(after))
    throw new AppError("conflict", "已有提交，不能再修改内容和题目。请另加一份新的。");
  if (after.capacity && activeRows(state, members.admissions).length > after.capacity)
    throw new AppError("conflict", "新名额少于已占用的名额，请提高上限后再试");
}
