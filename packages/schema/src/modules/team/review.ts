import type { ActivityView } from "../../activity";
import type { ContentReport } from "../../moderation";

export default function preview(item: ActivityView, row: ContentReport) {
  if (row.target_kind !== "team" || item.kind !== "team") return null;
  const team = item.data.teams.find((entry) => entry.id === row.target_id && !entry.hidden);
  if (!team) return null;
  return {
    title: team.name,
    body: [team.recruiting, ...team.gaps].filter(Boolean).join("\n"),
    images: [],
  };
}
