import type { ActivityView, AutomationKind } from "@jiaoji/schema";
import type { Display } from "../module-view";

export type AutomationActivity = Extract<ActivityView, { kind: AutomationKind }>;

export default {
  brief(item) {
    return item.open ? "仅主办方可起草和复制" : "开启后可用笔记起草";
  },
} satisfies Display<AutomationActivity>;
