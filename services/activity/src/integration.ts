import type {
  ActivityHomeModule,
  ActivityPresetIssue,
  ActivityView,
  EventTemplateId,
} from "@jiaoji/schema";
import type { CardSnapshot } from "./cards/snapshot";
import type { Row, Snapshot } from "./service/types";

export type SetupIssue = { field: ActivityPresetIssue["field"]; action: string };
export type InspectSettings = {
  row: Row;
  rows: Row[];
  template: EventTemplateId;
  selected: Set<string>;
};

/** 定制能力均跟随板块，不让装配层反查板块名。未声明复制方式时回到空白设置。 */
export type AssistantProjection = (
  view: ActivityView,
  tool: string,
  now: Date,
  personId?: string,
) => Record<string, unknown[]> | undefined;

export type AttachmentPolicy = {
  closeForManagers: boolean;
  recheck: boolean;
  label: string;
  missing: string;
  ended: string;
  forbidden: string;
  removeForbidden: string;
};
export interface ActivityIntegration {
  attachmentPolicy?: AttachmentPolicy;
  /** 只读本模块显式提供的到场口径，不推测状态的内部格式。 */
  attendance?: {
    field: string;
    actions: readonly string[];
    read: (
      records: unknown,
      members: Snapshot["members"],
    ) => { recorded: boolean; userIds: readonly string[] };
    label: (row: Row, rows: Row[]) => string;
  };
  wiringIssue?: SetupIssue;
  assistantData?: AssistantProjection;
  progress?: (view: ActivityView, snapshot: CardSnapshot) => ActivityHomeModule;
  copySettings?: (value: unknown, links: Readonly<Row["links"]>) => unknown;
  /** 板块在原始视图之外所需的已授权标题等字段。 */
  displayFields?: (
    row: Row,
    rows: Row[],
    isManager: boolean,
    closedSources?: ReadonlySet<string>,
  ) => Record<string, unknown>;
  setupIssues?: (input: InspectSettings) => SetupIssue[];
}
