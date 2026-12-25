/** activity 对其他服务开放的接口和清理动作。其他服务不直接查它的表。 */
import type { Db } from "@jiaoji/db";
import type { ACTIVITY_INTERNAL, InternalApi } from "@jiaoji/schema";
import { createActivityReader } from "./read";
import type { ActivityEvents } from "./service";

export { eraseActivityData, removeEventActivities } from "./service";

export function createActivityApi(
  db: Db,
  events: Pick<ActivityEvents, "roster">,
): InternalApi<typeof ACTIVITY_INTERNAL> {
  const reader = createActivityReader(db, events);
  return {
    pool: async ({ event_id, scope }) => ({ ids: await reader.pool(event_id, scope) }),
    projects: async ({ event_id }) => ({
      items: (await reader.projects(event_id)).map(
        ({ id, title, summary, team_name, members }) => ({
          id,
          title,
          summary,
          team_name,
          members,
        }),
      ),
    }),
  };
}
