import type { ActivityHomeModule, ActivityHomeAction, ActivityView } from "@jiaoji/schema";
import type { CardSnapshot } from "./snapshot";
import { endedAt, publicText } from "./source";
import { isUpcoming } from "../opening";

export function base(
  view: ActivityView,
  status: ActivityHomeModule["status"],
  actions: ActivityHomeAction[],
) {
  return { activity_id: view.id, title: publicText(view.title), status, actions };
}

export function availability(
  view: { config: { opens_at?: string | null; closes_at?: string | null } },
  snapshot: CardSnapshot,
  state: { completed: boolean; readonly?: boolean; blocked?: boolean },
) {
  const opens_at = view.config.opens_at ?? null;
  const deadline = "closes_at" in view.config ? view.config.closes_at : null;
  const closed = state.readonly || endedAt(deadline ?? null, snapshot);
  const waiting = isUpcoming(view.config, snapshot.now);
  // 已交件可以继续修改，但重新调整开放时间、资格或截止后不能继续写。
  const allowed = !closed && !waiting && !state.blocked;
  let status: ActivityHomeModule["status"];
  if (state.completed) status = "completed";
  else if (closed) status = "readonly";
  else if (waiting) status = "upcoming";
  else status = state.blocked ? "blocked" : "available";
  return { status, allowed, opens_at };
}
