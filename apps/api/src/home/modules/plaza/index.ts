import {
  originalSource,
  widgetByInstance,
  widgetId,
  sourceWidgetId,
  type WidgetEntry,
} from "@jiaoji/schema";
import type { HomeEntry } from "../../entry";
import type { HomeData } from "../../sources";

function permissions({ event, member, widgets }: HomeData, entry?: WidgetEntry) {
  const manager = member.role === "organizer" || member.duties.includes("admin");
  const posting = entry?.posting ?? event.settings.plaza.posting;
  return {
    can_post: !!entry?.open && (manager || posting === "members"),
    album:
      !!entry?.open &&
      widgets.some(
        (item) =>
          item.kind === originalSource("photos") &&
          item.open &&
          sourceWidgetId(item) === widgetId(entry),
      ),
  };
}
export default {
  community(data) {
    const original = widgetByInstance(data.widgets, "plaza");
    const linked = widgetByInstance(data.widgets, originalSource("photos"));
    return { ...permissions(data, original), album: !!linked?.open };
  },
  widget(data, entry) {
    const access = permissions(data, entry);
    const review = data.event.ended || data.phase?.period === "after";
    return {
      detail: review && access.album ? "相册" : undefined,
      readOnly: !access.can_post,
      canPost: access.can_post,
    };
  },
} satisfies HomeEntry;
