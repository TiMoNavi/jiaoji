/** activity 对其他服务开放的接口和清理动作。其他服务不直接查它的表。 */
import { canOpenNotification } from "./notification-availability";
import { createActivityCards } from "./cards";
import { createAttendance } from "./attendance";
import { creationSource } from "./creation-source";
import { recapReader } from "./recap";
import { automationAccess } from "./automation/access";
import type { ActivityEvents } from "./service/types";
import type { Db } from "@jiaoji/db";
import type { ACTIVITY_INTERNAL, ACTIVITY_PUBLICATION, InternalApi } from "@jiaoji/schema";
import { copyConfiguration } from "./copy/service";
import { createActivityPresets } from "./presets/service";
import { createActivityReader } from "./read";
import type { ActivitySignups, createActivityService } from "./service";

type ActivityReport = ReturnType<typeof createActivityService>["report"];

export { expireFeedback } from "./feedback";
export { eraseActivityData, removeEventActivities } from "./service";

export function createActivityApi(
  db: Db,
  signups: ActivitySignups,
  report: (userId: string, eventId: string) => ReturnType<ActivityReport>,
  events: ActivityEvents,
  clock?: () => Date,
): InternalApi<typeof ACTIVITY_INTERNAL & typeof ACTIVITY_PUBLICATION> & {
  recapFacts: ReturnType<typeof recapReader>;
} {
  const reader = createActivityReader(db, signups, clock, events);
  return {
    recapFacts: recapReader(signups),
    automationAccess: automationAccess(db, signups, events, clock),
    creationSource: creationSource(db, signups, events, clock),
    notificationTarget: async (input) => ({
      available: await canOpenNotification(db, signups, events, input, clock),
    }),
    ...createActivityCards(db, signups, events, clock),
    ...createAttendance(db, signups, events),
    ...createActivityPresets(db, signups),
    copyConfiguration: (input) => copyConfiguration(db, signups, input),
    report: ({ event_id, user_id }) => report(user_id, event_id),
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

export { removeInstanceFeedback } from "./feedback";
