import type { ActivityView } from "@jiaoji/schema";
import type { Board, Team } from "../../activity-types";
import { sourcesFor } from "../../resource-links";
export function linkedTeams(activity: Board, items: ActivityView[]) {
  return sourcesFor(items, "teams").find(
    (item): item is Team => item.id === activity.links.teams && "teams" in item.data,
  );
}
export function validProjectLink(text: string) {
  if (!text.trim()) return true;
  try {
    const url = new URL(text.trim());
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}
