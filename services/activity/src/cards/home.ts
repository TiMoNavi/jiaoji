import {
  ACTIVITY_KINDS,
  ActivityKind,
  type ActivityHome,
  type ActivityHomeModule,
  type ActivityView,
} from "@jiaoji/schema";
import type { CardSnapshot } from "./snapshot";
import { cards } from "./entry";
import { publicText } from "./source";
import { base } from "./progress";
import { moduleOf } from "../service/states";

function progress(view: ActivityView, snapshot: CardSnapshot): ActivityHomeModule {
  const render = moduleOf(view.kind).progress ?? cards[view.kind]?.progress;
  if (render) return render(view, snapshot);
  return { ...base(view, snapshot.ended ? "readonly" : "available", ["view"]), kind: view.kind };
}

export function activityHome(snapshot: CardSnapshot): ActivityHome {
  const agenda = Object.values(cards).find((item) => item?.agenda)?.agenda;
  const modules = snapshot.rows.map((row): ActivityHomeModule => {
    const view = snapshot.views.get(row.id);
    if (view) return progress(view, snapshot);
    return {
      kind: ActivityKind.parse(row.kind),
      title: publicText(row.title),
      activity_id: row.id,
      status: "closed",
      actions: [],
    };
  });
  return {
    event_id: snapshot.event.id,
    as_of: snapshot.now.toISOString(),
    ended: snapshot.ended,
    modules: modules.sort(
      (a, b) => ACTIVITY_KINDS.indexOf(a.kind) - ACTIVITY_KINDS.indexOf(b.kind),
    ),
    schedule: agenda?.(snapshot) ?? { current: null, next: null, upcoming: [], previous: null },
  };
}
