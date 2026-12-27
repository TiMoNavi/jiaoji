import type {
  ActivityHome,
  ActivityHomeAction,
  ActivityHomeModule,
  ActivityView,
} from "@jiaoji/schema";
import { ACTIVITY_KINDS, ActivityKind } from "@jiaoji/schema";
import type { CardSnapshot } from "./snapshot";
import { agenda } from "./sessions";
import { endedAt, publicText } from "./source";
import { taskAction } from "./entities";

type Of<Kind extends ActivityKind> = Extract<ActivityView, { kind: Kind }>;

function base(
  view: ActivityView,
  status: ActivityHomeModule["status"],
  actions: ActivityHomeAction[],
) {
  return { activity_id: view.id, title: publicText(view.title), status, actions };
}

function schedule(view: Of<"schedule">, snapshot: CardSnapshot): ActivityHomeModule {
  const { items } = view.config;
  const starts = items.map((item) => Date.parse(item.starts_at));
  const next = starts.length ? Math.min(...starts) : null;
  const upcoming = next !== null && next > snapshot.now.getTime();
  const status = snapshot.ended
    ? "readonly"
    : !items.length
      ? "blocked"
      : upcoming
        ? "upcoming"
        : "available";
  return {
    ...base(view, status, items.length ? ["view", "favorite"] : ["view"]),
    kind: view.kind,
    total: items.length,
    favorites: view.data.favorites.length,
    conflicts: view.data.conflicts?.length ?? 0,
    opens_at: upcoming ? new Date(next).toISOString() : null,
  };
}

function checkin(view: Of<"checkin">, snapshot: CardSnapshot): ActivityHomeModule {
  const session = view.links.sessions ? snapshot.views.get(view.links.sessions) : undefined;
  const linked = view.config.item_id !== null || Boolean(view.links.sessions);
  const available =
    !linked ||
    (session?.kind === "schedule" &&
      session.config.items.some((item) => item.id === view.config.item_id));
  const checked = Boolean(view.data.checked_in_at);
  const scan = available && !checked && snapshot.actor.participant && !snapshot.ended;
  const status = checked ? "completed" : !available ? "blocked" : scan ? "available" : "readonly";
  return {
    ...base(view, status, scan ? ["scan"] : []),
    kind: view.kind,
    checked_in: checked,
    item_id: available ? view.config.item_id : null,
  };
}

function team(view: Of<"team">, snapshot: CardSnapshot): ActivityHomeModule {
  const mine = view.data.teams.find((item) => item.id === view.data.my_team_id);
  const closed = endedAt(view.config.closes_at, snapshot);
  const actions: ActivityHomeAction[] = ["view"];
  if (mine && (mine.hidden || !closed)) actions.push("leave");
  if (!mine && !closed) {
    actions.push("create");
    if (
      view.data.teams.some((item) => item.recruitment_open && !view.data.applied.includes(item.id))
    )
      actions.push("apply");
  }
  const status = mine ? "completed" : closed ? "readonly" : "available";
  return {
    ...base(view, status, actions),
    kind: view.kind,
    joined: Boolean(mine),
    applied: view.data.applied.length,
    closes_at: view.config.closes_at,
    remaining: mine?.remaining ?? 0,
  };
}

function projects(view: Of<"board">, snapshot: CardSnapshot): ActivityHomeModule {
  const teams = view.links.teams ? snapshot.views.get(view.links.teams) : undefined;
  const member =
    teams?.kind === "team" &&
    teams.data.teams.some((item) => !item.hidden && item.id === teams.data.my_team_id);
  const blocked = Boolean(view.links.teams) && !member;
  const closed = endedAt(view.config.closes_at, snapshot);
  const submitted = view.data.entries.some(
    (entry) =>
      entry.mine || entry.members.some((person) => person.user_id === snapshot.actor.userId),
  );
  const status = submitted ? "completed" : closed ? "readonly" : blocked ? "blocked" : "available";
  return {
    ...base(view, status, blocked || closed ? ["view"] : ["view", "submit"]),
    kind: view.kind,
    submitted,
    by_team: view.data.by_team,
    closes_at: view.config.closes_at,
  };
}

function contest(view: Of<"contest">, snapshot: CardSnapshot): ActivityHomeModule {
  const { data, config } = view;
  const board = view.links.entries ? snapshot.views.get(view.links.entries) : undefined;
  const current = snapshot.now.getTime();
  const opens_at = config.opens_at ?? null;
  const upcoming = Boolean(opens_at && Date.parse(opens_at) > current);
  const closed = Boolean(config.closes_at && Date.parse(config.closes_at) <= current);
  const published = Boolean(data.published_at);
  const blocked = board?.kind !== "board" || !data.entries.length;
  const remaining = Math.max(0, config.audience_votes - data.my_votes.length);
  const others = data.entries.filter((entry) => !entry.mine);
  const fresh = others.some((entry) => !data.my_votes.includes(entry.id));
  const actions: ActivityHomeAction[] = ["view"];
  if (published && board) actions.push("results");
  if (!published && !blocked && !upcoming && !closed) {
    if (!snapshot.ended && fresh && remaining) actions.push("vote");
    if (!snapshot.ended && data.my_votes.length) actions.push("unvote");
    if (data.is_judge && others.length) actions.push("score");
  }
  const status = published
    ? "completed"
    : blocked
      ? "blocked"
      : upcoming
        ? "upcoming"
        : actions.length > 1
          ? "available"
          : "readonly";
  return {
    ...base(view, status, actions),
    kind: view.kind,
    voted: data.my_votes.length,
    remaining,
    judged: Object.keys(data.my_scores).length,
    is_judge: data.is_judge,
    published,
    opens_at,
    closes_at: config.closes_at,
  };
}

function tasks(view: Of<"tasks">, snapshot: CardSnapshot): ActivityHomeModule {
  const { tasks, closes_at } = view.config;
  const open = snapshot.actor.participant && !endedAt(closes_at, snapshot);
  const missing = tasks.filter((task) => !view.data.done[task.id]);
  const actions = new Set<ActivityHomeAction>(["view"]);
  if (open) for (const task of missing) actions.add(taskAction[task.verify]);
  const status = !tasks.length
    ? "blocked"
    : !missing.length
      ? "completed"
      : open
        ? "available"
        : "readonly";
  return {
    ...base(view, status, [...actions]),
    kind: view.kind,
    done: tasks.length - missing.length,
    total: tasks.length,
    closes_at,
  };
}

function lottery(view: Of<"lottery">, snapshot: CardSnapshot): ActivityHomeModule {
  const won = view.data.winners.some((item) => item.user_id === snapshot.actor.userId);
  const eligible = view.data.eligible && !snapshot.ended;
  const status = won
    ? "completed"
    : snapshot.ended
      ? "readonly"
      : eligible
        ? "available"
        : "blocked";
  const reasons = snapshot.ended ? ["活动已结束"] : view.data.eligibility_reasons;
  return { ...base(view, status, ["view"]), kind: view.kind, won, eligible, reasons };
}

function progress(view: ActivityView, snapshot: CardSnapshot): ActivityHomeModule {
  switch (view.kind) {
    case "schedule":
      return schedule(view, snapshot);
    case "checkin":
      return checkin(view, snapshot);
    case "team":
      return team(view, snapshot);
    case "board":
      return projects(view, snapshot);
    case "contest":
      return contest(view, snapshot);
    case "tasks":
      return tasks(view, snapshot);
    case "lottery":
      return lottery(view, snapshot);
  }
}

export function activityHome(snapshot: CardSnapshot): ActivityHome {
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
    schedule: agenda(snapshot),
  };
}
