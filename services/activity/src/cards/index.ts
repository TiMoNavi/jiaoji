import type { Db } from "@jiaoji/db";
import {
  ACTIVITY_KINDS,
  closedEntrances,
  type ActivityCardsRequest,
  type ActivityHomeRequest,
  type ActivityTeamRequest,
  type ActivityCards,
  type ActivityTeamContext,
} from "@jiaoji/schema";
import { listSettings } from "../service/store";
import { configuredRows, setupAdmissions } from "../presets/status";
import type { ActivityEvents, ActivitySignups } from "../service/types";
import { moduleOf } from "../service/states";
import { cardReader, snapshot, publicationTargets, type CardSnapshot } from "./snapshot";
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

/** 只返回本场开放的种类和关闭的入口标志。需要任命的板块额外核对入场编号。 */
async function enabled(
  { db, events, signups }: ReturnType<typeof cardReader>,
  eventId: string,
  now: Date,
) {
  const { events: gates } = await events.gates({ event_ids: [eventId] });
  const rows = await listSettings(db, eventId, true);
  if (!gates.length && !rows.length) return { kinds: [] };
  const [gate] = gates;
  if (gates.length !== 1 || !gate || gate.id.toLowerCase() !== eventId)
    throw new AppError("unavailable", "暂时无法核对活动入口，请刷新后重试");
  if (gate.status === "cancelled")
    return { kinds: [], entrances: { people: false, profile: false } };
  const active = new Set(
    configuredRows(rows, gate, await setupAdmissions(signups, eventId, rows))
      .filter((row) => row.open && availableToAssistant(row.kind, row.config, now))
      .map((row) => row.kind),
  );
  return {
    kinds: ACTIVITY_KINDS.filter((kind) => active.has(kind)),
    ...closedEntrances(gate.entrances),
  };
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
    enabledKinds: ({ event_id }: { event_id: string }) =>
      enabled(reader, event_id.toLowerCase(), clock()),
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
