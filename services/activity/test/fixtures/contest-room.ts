import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import type { EventGate, ActivityView, ContestConfig, UpdateActivity } from "@jiaoji/schema";
import { createActivityService, type ActivitySignups } from "../../src/service";

function participants() {
  const eventId = randomUUID();
  const host = randomUUID(),
    judge = randomUUID(),
    visitor = randomUUID(),
    reviewer = randomUUID();
  const makers = Array.from({ length: 4 }, () => randomUUID());
  const admissions = new Map<string, string>(
    [host, judge, visitor, reviewer, ...makers].map((id) => [id, randomUUID()]),
  );
  const signups: ActivitySignups = {
    standing: async ({ event_id, user_id }) => {
      if (event_id !== eventId || !admissions.has(user_id)) return { standing: null };
      const organizer = user_id === host;
      return {
        standing: {
          role: organizer ? "organizer" : "member",
          participant: !organizer,
          onsite: organizer,
        },
      };
    },
    roster: async ({ event_id }) => ({
      members:
        event_id !== eventId
          ? []
          : [...admissions].map(([id, admission_id]) => ({
              id,
              ...(admission_id ? { admission_id } : {}),
              role: id === host ? ("organizer" as const) : ("member" as const),
            })),
    }),
  };
  return { host, eventId, judge, reviewer, visitor, makers, admissions, signups };
}

function participantCards(
  people: ReturnType<typeof participants>,
  showNames: boolean,
): Parameters<typeof createActivityService>[2] {
  return async (ids) =>
    new Map(
      showNames
        ? ids.map((id) => [
            id,
            {
              id,
              status: "active" as const,
              displayName: "参赛人" + [...people.admissions.keys()].indexOf(id),
              handle: null,
              avatarUpdatedAt: null,
            },
          ])
        : [],
    );
}

export function activity(db: Db, showNames = false) {
  const people = participants();
  const cards = participantCards(people, showNames);
  const hooks: { duringNames?: () => void } = {};
  const { eventId, signups } = people;
  const now = new Date("2031-05-21T03:00:00Z");
  const gate = eventGate(eventId);
  const service = createActivityService(
    db,
    () => new Date(now),
    async (ids) => {
      const result = await cards(ids);
      hooks.duringNames?.();
      return result;
    },
    signups,
    {
      gates: async ({ event_ids }) => ({ events: event_ids?.includes(eventId) ? [gate] : [] }),
    },
  );
  const action = (
    user: string,
    id: string,
    name: string,
    input: unknown = {},
    request_id: string = randomUUID(),
  ) => service.act(user, eventId, id, { action: name, input, request_id });
  return { ...people, service, action, now, gate, hooks };
}

function eventGate(eventId: string): EventGate {
  return {
    id: eventId,
    title: "街巷地图设计赛",
    status: "published",
    invite_code: "MAP2031",
    join_policy: "open",
    people_visibility: "members",
    registration_paused: false,
    join_deadline: null,
    capacity: 200,
    ends_at: null,
    created_at: "2031-05-10T10:00:00Z",
  };
}

type Room = ReturnType<typeof activity>;

function asContest(view: ActivityView | undefined) {
  if (view?.kind !== "contest") throw Error("未找到比赛");
  return view;
}

async function submissions(room: Room, teams: boolean) {
  const { host, eventId, service, makers, action } = room;
  const group = teams ? await service.create(host, eventId, { kind: "team" }) : null;
  const board = await service.create(host, eventId, {
    kind: "board",
    links: group ? { teams: group.id } : {},
  });
  const ids: string[] = [];
  const groups: string[] = [];
  async function submit(maker: string, title: string) {
    const next = await action(maker, board.id, "submit", {
      title,
      url: "",
      summary: "地图作品",
      gaps: [],
    });
    if (next.kind !== "board") throw Error("未找到看板");
    return next.data.entries.find((entry) => entry.title === title)!.id;
  }
  for (const [index, maker] of makers.entries()) {
    if (group) {
      const next = await action(maker, group.id, "create", {
        name: "步道队" + index,
        recruiting: "",
      });
      if (next.kind !== "team") throw Error("未找到队伍");
      groups.push(next.data.my_team_id!);
    }
    ids.push(await submit(maker, "街巷" + index));
  }
  return { board: board.id, submit, ids, group: group?.id, groups };
}

function controls(room: Room, id: string) {
  const { host, eventId, service, action } = room;
  async function get(user: string = host) {
    const { items } = await service.list(user, eventId);
    return asContest(items.find((view) => view.id === id));
  }
  async function view(user?: string) {
    return (await get(user)).data;
  }
  async function update(patch: Omit<UpdateActivity, "version">) {
    const { version } = await get();
    return asContest(await service.update(host, eventId, id, { ...patch, version }));
  }
  async function configure(change: Partial<ContestConfig>) {
    return update({ config: { ...(await get()).config, ...change } });
  }
  const vote = (user: string, entry_id: string, on = true, request?: string) =>
    action(user, id, "vote", { entry_id, on }, request);
  const rate = (user: string, entry_id: string, scores: Record<string, number>) =>
    action(user, id, "score", { entry_id, scores });
  const publish = async (user: string = host) => asContest(await action(user, id, "publish")).data;
  const assign = (entry_id: string, track: string) =>
    action(host, id, "assign", { entry_id, track });
  async function metrics() {
    const { sections } = await service.report(host, eventId);
    return sections.find((section) => section.title === "比赛")!.metrics;
  }
  return { id, get, view, update, configure, vote, rate, publish, assign, metrics };
}

export async function contestRoom(db: Db, teams = false) {
  const room = activity(db);
  const { host, eventId, judge, reviewer, service } = room;
  const board = await submissions(room, teams);
  const design = randomUUID(),
    demo = randomUUID();
  const config: ContestConfig = {
    criteria: [
      { id: design, name: "创意", max: 6 },
      { id: demo, name: "演示", max: 4 },
    ],
    judges: [judge, reviewer],
    tracks: ["设计", "应用"],
    audience_votes: 1,
    closes_at: null,
  };
  const match = await service.create(host, eventId, {
    kind: "contest",
    links: { entries: board.board },
    config,
  });
  const controlsForMatch = controls(room, match.id);
  const score = (user: string, entry: string, first = 5, second = 3) =>
    controlsForMatch.rate(user, entry, { [design]: first, [demo]: second });
  const [one, two, three, four] = board.ids as [string, string, string, string];
  return {
    ...room,
    ...board,
    ...controlsForMatch,
    config,
    design,
    demo,
    score,
    one,
    two,
    three,
    four,
  };
}
