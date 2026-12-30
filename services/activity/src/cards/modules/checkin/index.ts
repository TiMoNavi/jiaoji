import type { ActivityHomeModule, ActivityView } from "@jiaoji/schema";
import type { CheckinState } from "../../../modules/checkin";
import type { Row } from "../../../service/types";
import { confirmed } from "../../../attendance/ledger";
import type { CardSnapshot } from "../../snapshot";
import { base, availability } from "../../progress";

function forAdmission(row: Row, userId: string, admission: string | undefined) {
  const state = row.state as CheckinState;
  const own = state.present[userId];
  const present = own && confirmed(own, admission) ? { [userId]: own } : {};
  return { ...row, state: { ...state, present } };
}

export function progressOf(view: ActivityView, snapshot: CardSnapshot): ActivityHomeModule {
  if (view.kind !== "checkin") throw new Error("入口与板块类型不一致");
  const session = view.links.sessions ? snapshot.views.get(view.links.sessions) : undefined;
  const linked = view.config.item_id !== null || Boolean(view.links.sessions);
  const item =
    session && "items" in session.config
      ? session.config.items.find((item) => item.id === view.config.item_id)
      : undefined;
  if (linked && (!item || (snapshot.track && item.track && snapshot.track !== item.track))) {
    return { ...base(view, "blocked", []), kind: view.kind };
  }
  const checked = Boolean(view.data.checked_in_at);
  const { status, opens_at } = availability(view, snapshot, {
    completed: checked,
    readonly: !snapshot.actor.participant,
  });
  return {
    ...base(view, status, status === "available" ? ["scan"] : []),
    kind: view.kind,
    opens_at,
    checked_in: checked,
    ...(item ? { schedule_id: view.links.sessions } : {}),
    item_id: view.config.item_id,
  };
}

export default { progress: progressOf, forAdmission };
