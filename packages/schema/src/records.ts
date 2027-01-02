import type { WindowApproval } from "./isolation";
import { z } from "zod";
import { IsoDateTime } from "./common";
import type { recordsIds, externalIds, automationIds } from "./generated/extensions/catalog";

export type RecordKind = (typeof recordsIds)[number] | ExternalKind;
export type ExternalKind = (typeof externalIds)[number];
export type AutomationKind = (typeof automationIds)[number];

/** 图标是固定坐标系中的单条路径，不能嵌入图片、网址或脚本。 */
export const BlockIcon = z
  .string()
  .max(1000)
  .regex(/^[Mm][MmLlAaVvHhSsQqZzCcTtEe0-9.+,\s-]*$/);

const choice = z.string().trim().min(1).max(60);
const choices = z
  .array(choice)
  .max(20)
  .refine((xs) => new Set(xs).size === xs.length);

export const RecordField = z
  .strictObject({
    id: z
      .string()
      .regex(/^[a-z][a-z0-9_]{0,29}$/)
      .refine((v) => !Object.hasOwn(Object.prototype, v) && v !== "prototype"),
    label: z.string().trim().min(1).max(60),
    type: z.enum(["short", "long", "single", "multiple"]),
    required: z.boolean().optional(),
    choices: choices.optional(),
  })
  .refine(
    (f) =>
      f.type === "single" || f.type === "multiple"
        ? (f.choices?.length ?? 0) >= 2
        : f.choices === undefined,
    "选择题需要两个以上不同的选项",
  );
export type RecordField = z.infer<typeof RecordField>;
export const RecordFields = z
  .array(RecordField)
  .max(20)
  .refine((xs) => new Set(xs.map((x) => x.id)).size === xs.length, "字段编号重复");

export interface CollectionDescription {
  cardinality: "none" | "one" | "many";
  visibility: "self" | "totals" | "members";
  fields:
    | readonly Readonly<Omit<RecordField, "choices"> & { choices?: readonly string[] }>[]
    | "questions"
    | "options";
  submitLabel?: string;
  withdrawLabel?: string;
  exportFields?: readonly string[];
}

/** 正文、问卷和图片只在开放且获得许可的视图中提供。 */
export const RecordConfig = z
  .strictObject({
    icon: BlockIcon.optional(),
    opens_at: IsoDateTime.nullable().optional(),
    closes_at: IsoDateTime.nullable().optional(),
    body: z.string().trim().max(3000).optional(),
    image: z.string().max(131110).optional(),
    questions: RecordFields.optional(),
    options: choices.optional(),
    capacity: z.int().positive().max(5000).nullable().optional(),
    notify: z.boolean().optional(),
  })
  .refine(
    (c) => !c.opens_at || !c.closes_at || Date.parse(c.opens_at) < Date.parse(c.closes_at),
    "请把结束时间设在开放时间之后",
  );
export type RecordConfig = z.infer<typeof RecordConfig> & {
  window_approval?: WindowApproval;
};

export type FieldAnswers = Record<string, string | string[]>;
/** 不返回真实用户编号、入场编号或内部权限。编号只标识本板块的一次提交。 */
export interface PublicRecord {
  id: string;
  values: FieldAnswers;
  mine?: boolean;
}

export interface RecordData {
  /** 由外部板块引擎核准后才可见，不向窗口透传。 */
  window?: WindowApproval;
  unavailable?: boolean;
  /** 仅用于辨认当前表单是否仍属同一场次、实例和同一次入场。 */
  commit_scope?: string;
  has_image?: boolean;
  /** 仅管理者可见。产生记录后题意保持不变，即使参加者已撤回。 */
  sealed?: boolean;
  mine: PublicRecord[];
  items?: PublicRecord[];
  count?: number;
  totals?: Record<string, number>;
  content?: Pick<RecordConfig, "body" | "image" | "questions" | "options" | "capacity">;
  can_submit?: boolean;
  can_withdraw?: boolean;
}

export type AutomationView = {
  [K in AutomationKind]: { kind: K; config: Record<string, never>; data: Record<string, never> };
}[AutomationKind];

export type RecordView = {
  [K in RecordKind]: { kind: K; config: RecordConfig; data: RecordData };
}[RecordKind];
