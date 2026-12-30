import { blockDefinition } from "@jiaoji/schema";
import type { HomeEntry } from "../../entry";
import type { HomeData } from "../../sources";

function community({ event, member, widgets }: HomeData) {
  const active = widgets.some((item) => item.kind === "plaza" && item.open);
  const manager = member.role === "organizer" || member.duties.includes("admin");
  return {
    can_post: active && (manager || event.settings.plaza.posting === "members"),
    album:
      active &&
      widgets.some(
        (item) => item.open && blockDefinition(item.kind).integration?.dependsOn === "plaza",
      ),
  };
}
export default {
  community,
  widget(data) {
    const access = community(data);
    const review = data.event.ended || data.phase?.period === "after";
    return { detail: review && access.album ? "相册" : undefined, readOnly: !access.can_post };
  },
} satisfies HomeEntry;
