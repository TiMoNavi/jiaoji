import { eventFill, modelIdea } from "@jiaoji/event/autofill";
import type { EventDrafter } from "@jiaoji/event/draft";
import { defaultEventKind, EventSuggestion, eventTemplate } from "@jiaoji/schema";

/** 离线没有模型。只认“名称：”“地点：”“限 20 人”这种固定写法来顶替，再交给正式的格式核对。 */
export const sampleDrafter: EventDrafter = async (idea, signal) => {
  signal?.throwIfAborted();
  const text = modelIdea(idea);
  const [first = ""] = text.split(/[，,。；;！!\r\n]/u);
  const title = first.replace(/^(?:活动)?名称[：:]/u, "").trim();
  const place = /地点[：:]\s*([^，,。；;]+)/u.exec(text)?.[1];
  const capacity = /(?:限|最多)\s*(\d+)\s*人/u.exec(text)?.[1];
  const fill = eventFill({ title, place, capacity }, new Date());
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
