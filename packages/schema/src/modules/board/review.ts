import type { ActivityView } from "../../activity";
import type { ContentReport } from "../../moderation";

export default function preview(item: ActivityView, row: ContentReport) {
  if (row.target_kind !== "project" || item.kind !== "board") return null;
  const project = item.data.entries.find((entry) => entry.id === row.target_id);
  if (!project) return null;
  const body = [project.summary, ...project.gaps, project.url].filter(Boolean).join("\n");
  return { title: project.title, body, images: [] };
}
