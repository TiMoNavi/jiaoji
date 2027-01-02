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
import { canFindTeammates, taskAction } from "./entities";
import { isUpcoming } from "../opening";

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
  // 环节开始前就能查阅和收藏。具体开场时间由当前和下一个环节提供。
  const status = snapshot.ended ? "readonly" : items.length ? "available" : "blocked";
  return {
    ...base(view, status, items.length ? ["view", "favorite"] : ["view"]),
    kind: view.kind,
    total: items.length,
    favorites: view.data.favorites.length,
    conflicts: view.data.conflicts?.length ?? 0,
  };
}

function availability(
  view: Of<"checkin" | "board" | "tasks" | "lottery">,
  snapshot: CardSnapshot,
  state: { completed: boolean; readonly?: boolean; blocked?: boolean },
) {
  const opens_at = view.config.opens_at ?? null;
  const deadline = "closes_at" in view.config ? view.config.closes_at : null;
  const closed = state.readonly || endedAt(deadline, snapshot);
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

function checkin(view: Of<"checkin">, snapshot: CardSnapshot): ActivityHomeModule {
  const session = view.links.sessions ? snapshot.views.get(view.links.sessions) : undefined;
  const linked = view.config.item_id !== null || Boolean(view.links.sessions);
  const item =
    session?.kind === "schedule"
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
    can_find_teammates: canFindTeammates(mine, view.data.my_team_id, snapshot),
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
  const submitted = view.data.entries.some(
    (entry) =>
      entry.mine || entry.members.some((person) => person.user_id === snapshot.actor.userId),
  );
  const { status, allowed, opens_at } = availability(view, snapshot, {
    completed: submitted,
    blocked,
  });
  return {
    ...base(view, status, allowed ? ["view", "submit"] : ["view"]),
    kind: view.kind,
    opens_at,
    submitted,
    by_team: view.data.by_team,
    closes_at: view.config.closes_at,
  };
}

function contestWindow(view: Of<"contest">, snapshot: CardSnapshot) {
  const board = view.links.entries ? snapshot.views.get(view.links.entries) : undefined;
  const own = view.config.opens_at ?? null;
  const source = board?.kind === "board" ? board.config.opens_at : null;
  const opens_at = source && (!own || Date.parse(source) > Date.parse(own)) ? source : own;
  const { closes_at } = view.config;
  const closed = Boolean(closes_at && Date.parse(closes_at) <= snapshot.now.getTime());
  const upcoming = !closed && board?.kind === "board" && isUpcoming({ opens_at }, snapshot.now);
  return { board, opens_at, closed, upcoming };
}

function contest(view: Of<"contest">, snapshot: CardSnapshot): ActivityHomeModule {
  const { data, config } = view;
  const { board, opens_at, closed, upcoming } = contestWindow(view, snapshot);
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
    : upcoming
      ? "upcoming"
      : blocked
        ? "blocked"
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
  const missing = tasks.filter((task) => !view.data.done[task.id]);
  const { status, allowed, opens_at } = availability(view, snapshot, {
    completed: tasks.length > 0 && !missing.length,
    readonly: !snapshot.actor.participant,
    blocked: !tasks.length,
  });
  const actions = new Set<ActivityHomeAction>(["view"]);
  if (allowed) for (const task of missing) actions.add(taskAction[task.verify]);
  return {
    ...base(view, status, [...actions]),
    kind: view.kind,
    opens_at,
    done: tasks.length - missing.length,
    total: tasks.length,
    closes_at,
  };
}

function lottery(view: Of<"lottery">, snapshot: CardSnapshot): ActivityHomeModule {
  const won = view.data.winners.some((item) => item.user_id === snapshot.actor.userId);
  const results = view.data.winners.length > 0;
  const { status, allowed, opens_at } = availability(view, snapshot, {
    completed: won,
    readonly: results && !view.data.eligible,
    blocked: !view.data.eligible,
  });
  const reasons = snapshot.ended ? ["活动已结束"] : view.data.eligibility_reasons;
  return {
    ...base(view, status, results ? ["view", "results"] : ["view"]),
    kind: view.kind,
    opens_at,
    won,
    eligible: allowed,
    reasons,
  };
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
