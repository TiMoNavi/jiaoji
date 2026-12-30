import type { ActivityKind, ActivityView } from "./activity";
import type { ContentReport } from "./moderation";
import { blockDefinition, widgetIds } from "./extensions";
import { reviewers } from "./generated/extensions/reviews";

type Review = (
  item: ActivityView,
  row: ContentReport,
) => { title: string; body: string; images: string[] } | null;
const providers: Partial<Record<ActivityKind, Review>> = reviewers;
const posting = widgetIds.filter((key) => blockDefinition(key).integration?.posting);
const originalPost =
  posting.length === 1 ? blockDefinition(posting[0]!).integration?.legacyId : undefined;

/** 旧回执省略入口号，只允许与原发布入口对照。 */
export function reportInstance(row: ContentReport) {
  return row.target_kind === "post" ? (row.instance_id ?? originalPost) : undefined;
}
export function reviewOriginal(item: ActivityView, row: ContentReport) {
  if (item.id !== row.activity_id || !Object.hasOwn(providers, item.kind)) return null;
  return providers[item.kind]?.(item, row) ?? null;
}
