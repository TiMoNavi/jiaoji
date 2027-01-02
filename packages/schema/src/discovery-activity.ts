import { z } from "zod";
import { ActivityCard } from "./internal/activity-cards";

const [team, project, session, task] = ActivityCard.options;
const common = {
  kind: true,
  activity_id: true,
  target_id: true,
  title: true,
  actions: true,
} as const;

/** 公开卡片只选定可展示的字段。作者编号和复核用的版本留在服务内部。 */
export const DiscoveryActivityCard = z.discriminatedUnion("kind", [
  team.pick({ ...common, recruiting: true, gaps: true, remaining: true }),
  project.pick({ ...common, summary: true, team_name: true, gaps: true, placements: true }),
  session.pick({
    ...common,
    track: true,
    location: true,
    speaker: true,
    starts_at: true,
    ends_at: true,
    favorite: true,
    when: true,
  }),
  task.pick({ ...common, description: true, verify: true }),
]);
export type DiscoveryActivityCard = z.infer<typeof DiscoveryActivityCard>;
