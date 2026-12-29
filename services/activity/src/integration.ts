import type {
  ActivityHomeModule,
  ActivityPresetIssue,
  ActivityView,
  EventTemplateId,
} from "@jiaoji/schema";
import type { CardSnapshot } from "./cards/snapshot";
import type { Row } from "./service/types";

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

export interface ActivityIntegration {
  assistantBeforeOpening?: boolean;
  assistantData?: AssistantProjection;
  progress?: (view: ActivityView, snapshot: CardSnapshot) => ActivityHomeModule;
  copySettings?: (value: unknown) => unknown;
  setupIssues?: (input: InspectSettings) => SetupIssue[];
}
