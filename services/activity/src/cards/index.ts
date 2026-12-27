import { eq, and } from "drizzle-orm";
import type { Db } from "@jiaoji/db";
import {
  ACTIVITY_KINDS,
  type ActivityCardsRequest,
  type ActivityHomeRequest,
  type ActivityTeamRequest,
  type ActivityCards,
  type ActivityTeamContext,
} from "@jiaoji/schema";
import { activities } from "../db";
import type { ActivityEvents, ActivitySignups } from "../service/types";
import { moduleOf } from "../service/states";
import { cardReader, snapshot, type Publications, type CardSnapshot } from "./snapshot";
import { currentCards } from "./source";
import { currentTeam } from "./entities";
import { activityHome } from "./home";

function items(snapshot: CardSnapshot) {
  return snapshot.rows.flatMap((row) => {
    const view = snapshot.views.get(row.id);
    const cards = moduleOf(row.kind).cards;
    return view && cards ? cards({ row, view, snapshot }) : [];
  });
}

/** 助手开关不需要配置内容、成员、出席情况或发布状态。 */
async function enabled(db: Db, eventId: string) {
  const rows = await db
    .select({ kind: activities.kind })
    .from(activities)
    .where(and(eq(activities.eventId, eventId), eq(activities.open, true)));
  const active = new Set(rows.map((row) => row.kind));
  return { kinds: ACTIVITY_KINDS.filter((kind) => active.has(kind)) };
}

export function createActivityCards(
  db: Db,
  signups: ActivitySignups,
  events: ActivityEvents,
  profiles: Publications,
  clock: () => Date = () => new Date(),
) {
  const reader = cardReader(db, signups, events, profiles, clock);
  return {
    enabledKinds: ({ event_id }: { event_id: string }) => enabled(db, event_id),
    async home(input: ActivityHomeRequest) {
      return activityHome(await snapshot(reader, input, "home"));
    },
    async cards(input: ActivityCardsRequest): Promise<ActivityCards> {
      const state = await snapshot(reader, input, "cards");
      return {
        event_id: state.event.id,
        as_of: state.now.toISOString(),
        items: currentCards(items(state), input.references),
      };
    },
    async teamContext(input: ActivityTeamRequest): Promise<ActivityTeamContext> {
      const state = await snapshot(reader, input, "team");
      return {
        event_id: state.event.id,
        as_of: state.now.toISOString(),
        team: currentTeam(state, input),
      };
    },
  };
}
