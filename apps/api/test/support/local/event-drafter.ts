import { eventFill, modelIdea } from "@jiaoji/event/autofill";
import type { EventDrafter } from "@jiaoji/event/draft";
import { defaultEventKind, EventSuggestion, eventTemplate } from "@jiaoji/schema";

/** 离线只把第一句交给正式的名称核对逻辑。联调提示和兜底字段不进入填表结果。 */
export const sampleDrafter: EventDrafter = async (idea, signal) => {
  signal?.throwIfAborted();
  const [first] = modelIdea(idea).split(/[，,。；;！!\r\n]/u);
  const fill = eventFill(idea, first?.trim() ?? "");
  return EventSuggestion.parse({
    fill,
    title: fill.title ?? "",
    subtitle: "本机离线示例",
    keywords: [],
    description: fill.description ?? "",
    audience: "",
    kind: fill.template_id ? eventTemplate(fill.template_id).kind : defaultEventKind,
  });
};
