import type { WindowDescription, AutomationDescription } from "./isolation";
import type { CollectionDescription } from "./records";
import type { ActivityKind, ActivityResource } from "./activity";
import {
  type nativeIds,
  activityIds,
  blockData,
  widgetIds,
  additionalIds,
} from "./generated/extensions/catalog";

export { widgetIds, additionalIds };
export { templateData, draftData, posterData } from "./generated/extensions/catalog";
export type NativeKind = (typeof nativeIds)[number];
export type BlockKey = keyof typeof blockData;
export type AdditionalKind = (typeof additionalIds)[number];
export type WidgetKind = (typeof widgetIds)[number];

export interface BlockCapability {
  defaultEnabled?: boolean;
  order?: number;
  capability: string;
  tool: string;
  label: string;
  description: string;
  read: "public" | "self" | "published" | "own_progress" | "totals";
  audience: "member" | "organizer";
}

export interface SettingField {
  /** 不向参与者或助手传递管理设置中保存的身份原值。 */
  private?: "omit" | "empty_list";
  key: string;
  label: string;
  control:
    "text" | "long_text" | "number" | "options" | "time" | "toggle" | "items" | "choice" | "image";
  hint?: string;
  min?: number;
  max?: number;
  choices?: readonly string[];
  required?: boolean;
  default?: string | number | boolean;
}

export interface HomeDescription {
  detail: string;
  blocked?: string;
  results?: string;
  resultButton?: string;
  panelTitle?: string;
  activeAfterEnd?: boolean;
  checkInDesk?: boolean;
  sourceCaption?: string;
  followLink?: { slot: string; label: string };
  closedCompanion?: { kind: string; headline: string };
}

/** 只描述参加者能知道的规则。权限、内容、状态和动作由对应服务计算。 */
export interface BlockDescription {
  kind: BlockKey;
  title: string;
  label: string;
  description: string;
  icon: string;
  prop?: string;
  engine: "native" | "records" | "widget" | "external" | "automation";
  order: number;
  version: number;
  settings: readonly SettingField[];
  actions: Readonly<Record<string, readonly ("member" | "organizer" | "onsite")[]>>;
  access: { member: string; organizer: string };
  needs: Readonly<Record<string, ActivityResource>>;
  provides: readonly ActivityResource[];
  home: HomeDescription;
  pages: readonly string[];
  columns: readonly string[];
  reportSummary?: { title: string; columns: readonly string[] };
  notifications: readonly string[];
  recommendation: readonly string[];
  retention: {
    period: "event" | "thirty_days";
    erasure: "remove" | "anonymize" | "no_personal_data";
  };
  ai: readonly BlockCapability[];
  collection?: CollectionDescription;
  /** 仅允许内置板块提前说明规则，实际结果仍按权限裁剪。 */
  assistantBeforeOpening?: boolean;
  integration?: {
    initial?: "always" | "linked" | "guide";
    dependsOn?: WidgetKind;
    legacyId?: string;
    posting?: boolean;
    photos?: boolean;
  };
  automation?: AutomationDescription;
  external?: WindowDescription;
}

const blocks: Record<BlockKey, BlockDescription> = blockData;

/** 读取外部输入用 findBlock，内部已验证的名称才可直接取说明。 */
export function blockDefinition(kind: BlockKey): BlockDescription {
  if (!Object.hasOwn(blocks, kind)) throw new Error("找不到对应板块说明");
  return blocks[kind];
}
export function findBlock(kind: string): BlockDescription | undefined {
  return Object.hasOwn(blocks, kind) ? blocks[kind as BlockKey] : undefined;
}
export const BLOCKS = Object.values(blocks);
export const ACTIVITY_BLOCKS = activityIds.map(blockDefinition);
export function activityMap<T>(select: (value: BlockDescription) => T): Record<ActivityKind, T> {
  return Object.fromEntries(activityIds.map((k) => [k, select(blocks[k])])) as Record<
    ActivityKind,
    T
  >;
}
