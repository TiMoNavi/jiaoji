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
import {
  cardReader,
  snapshot,
  openingTime,
  publicationTargets,
  type CardSnapshot,
} from "./snapshot";
import { availableToAssistant } from "../opening";
import { currentCards } from "./source";
import { cards } from "./entry";
import { AppError } from "@jiaoji/server";
import { activityHome } from "./home";

function items(snapshot: CardSnapshot) {
  return snapshot.rows.flatMap((row) => {
    const view = snapshot.views.get(row.id);
    const cards = moduleOf(row.kind).cards;
    return view && cards ? cards({ row, view, snapshot }) : [];
  });
}

/** 助手开关只取板块类型和开放时刻，不读取现场数据。 */
async function enabled(db: Db, eventId: string, now: Date) {
  const rows = await db
    .select({ kind: activities.kind, opens_at: openingTime })
    .from(activities)
    .where(and(eq(activities.eventId, eventId), eq(activities.open, true)));
  const active = new Set(
    rows.filter((row) => availableToAssistant(row.kind, row, now)).map((row) => row.kind),
  );
  return { kinds: ACTIVITY_KINDS.filter((kind) => active.has(kind)) };
}

export function createActivityCards(
  db: Db,
  signups: ActivitySignups,
  events: ActivityEvents,
  clock: () => Date = () => new Date(),
) {
  const reader = cardReader(db, signups, events, clock);
  return {
    publicationTargets: (input: ActivityHomeRequest) => publicationTargets(reader, input),
    enabledKinds: ({ event_id }: { event_id: string }) => enabled(db, event_id, clock()),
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
      const state = await snapshot(reader, input, "context");
      const row = state.rows.find((item) => item.id === input.activity_id.toLowerCase());
      const currentTeam = row && cards[row.kind]?.currentTeam;
      if (!currentTeam) throw new AppError("not_found", "没有这支队伍，请返回活动查看");
      return {
        event_id: state.event.id,
        as_of: state.now.toISOString(),
        team: currentTeam(state, input),
      };
    },
  };
}
