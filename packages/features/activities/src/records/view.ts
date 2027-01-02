import { blockDefinition, type ActivityView, type RecordKind } from "@jiaoji/schema";
import type { Display } from "../module-view";

export type RecordActivity = Extract<ActivityView, { kind: RecordKind }>;
export function rules(activity: RecordActivity) {
  const defined = blockDefinition(activity.kind);
  if (!defined.collection) throw new Error("没有对应的登记说明");
  return defined.collection;
}

export default {
  brief(item) {
    const { config, data } = item;
    const rule = rules(item);
    if (rule.cardinality === "none")
      return config.image ? "已设置配图" : config.body ? "已填写正文" : "待填写图文";
    if (rule.fields === "questions" && !config.questions?.length) return "待添加题目";
    if (rule.fields === "options" && !config.options?.length) return "待填写选项";
    const total = data.count ?? 0;
    return config.capacity ? `已占 ${total} / ${config.capacity} 个名额` : `已有 ${total} 份提交`;
  },
} satisfies Display<RecordActivity>;
