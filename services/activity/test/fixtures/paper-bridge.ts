import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import type { ActivityView, EventGate } from "@jiaoji/schema";
import { createActivityService, type ActivitySignups } from "../../src/service";

export const bridgeTasks = {
  self: { id: randomUUID(), title: "折好桥面", description: "", verify: "self" },
  code: { id: randomUUID(), title: "打卡展台", description: "", verify: "code" },
  manual: { id: randomUUID(), title: "承重挑战", description: "", verify: "organizer" },
} as const;
export const prizes = [
  { id: randomUUID(), name: "纸桥纪念章", count: 1 },
  { id: randomUUID(), name: "折纸套装", count: 1 },
];
export const deadline = "2031-05-05T08:00:00.000Z";
export const tasks = { tasks: Object.values(bridgeTasks), closes_at: deadline };

function attendees() {
  const host = randomUUID();
  const admin = randomUUID();
  const staff = randomUUID();
  const designer = randomUUID();
  const builder = randomUUID();
  const admissions = new Map<string, string | undefined>(
    [host, admin, staff, designer, builder].map((id) => [id, randomUUID()]),
  );
  return { host, admin, staff, designer, builder, admissions };
}

function enrollment(eventId: string, people: ReturnType<typeof attendees>): ActivitySignups {
  const { host, admin, staff, admissions } = people;
  return {
    async standing({ event_id, user_id }) {
      if (event_id !== eventId || !admissions.has(user_id)) return { standing: null };
      const manager = user_id === host || user_id === admin;
      return {
        standing: {
          role: manager ? "organizer" : "member",
          participant: user_id !== host,
          onsite: manager || user_id === staff,
        },
      };
    },
    async roster({ event_id }) {
      if (event_id !== eventId) return { members: [] };
      return {
        members: [...admissions].map(([id, admission_id]) => ({
          id,
          admission_id,
          role: id === host ? ("organizer" as const) : ("member" as const),
        })),
      };
    },
  };
}

function entry(id: string): EventGate {
  return {
    id,
    title: "纸桥同好会",
    status: "published",
    invite_code: null,
    join_policy: "open",
    people_visibility: "members",
    registration_paused: false,
    join_deadline: null,
    capacity: 30,
    ends_at: "2031-05-05T10:00:00Z",
    created_at: "2031-05-01T12:00:00Z",
  };
}

type Service = ReturnType<typeof createActivityService>;

function operations(service: Service, eventId: string, host: string) {
  async function act(
    userId: string,
    id: string,
    action: string,
    input: unknown,
    requestId: string = randomUUID(),
  ) {
    return service.act(userId, eventId, id, { action, input, request_id: requestId });
  }
  async function configure(
    id: string,
    change: { config?: unknown; links?: Record<string, string>; open?: boolean },
  ) {
    const existing = await service.list(host, eventId);
    const version = existing.items.find((item) => item.id === id)!.version;
    return service.update(host, eventId, id, { version, ...change });
  }
  async function view(userId: string, kind: "tasks" | "lottery") {
    const result = await service.list(userId, eventId);
    return result.items.find((item) => item.kind === kind)!;
  }
  return { act, configure, view };
}

export function results(view: ActivityView) {
  if (view.kind !== "lottery") throw new Error("样例缺少抽奖");
  return view.data;
}

export function progress(view: ActivityView) {
  if (view.kind !== "tasks") throw new Error("样例缺少打卡");
  return view.data;
}

export async function paperBridge(db: Db, min_tasks = 2) {
  const people = attendees();
  const { host } = people;
  const eventId = randomUUID();
  const now = new Date("2031-05-05T07:59:59Z");
  const service = createActivityService(
    db,
    () => new Date(now),
    async () => new Map(),
    enrollment(eventId, people),
    {
      gates: async ({ event_ids = [] }) => ({
        events: event_ids.includes(eventId) ? [entry(eventId)] : [],
      }),
    },
  );
  const arrival = await service.create(host, eventId, { kind: "checkin" });
  const taskBoard = await service.create(host, eventId, { kind: "tasks", config: tasks });
  const links = { attendees: arrival.id, completions: taskBoard.id };
  const lottery = await service.create(host, eventId, {
    kind: "lottery",
    config: { min_tasks, prizes },
    links,
  });
  const actions = challenges(service, eventId, host, arrival.id, taskBoard.id, lottery.id);
  return {
    ...people,
    service,
    eventId,
    now,
    ...actions,
    arrival: arrival.id,
    board: taskBoard.id,
    lottery: lottery.id,
    links,
  };
}

function challenges(
  service: Service,
  eventId: string,
  host: string,
  arrival: string,
  board: string,
  lottery: string,
) {
  const { act, configure, view } = operations(service, eventId, host);
  const complete = (user: string, task_id: string, code?: string) =>
    act(user, board, "complete", { task_id, code });
  const mark = (actor: string, user_id: string, task_id: string, done = true) =>
    act(actor, board, "mark", { user_id, task_id, done });
  const checkIn = (user_id: string, present = true) =>
    act(host, arrival, "mark", { user_id, present });
  const draw = (index = 0, actor: string = host, requestId?: string) =>
    act(actor, lottery, "draw", { prize_id: prizes[index]!.id }, requestId);
  const revoke = (user_id: string) => act(host, lottery, "void", { user_id });
  const taskView = async (user: string) => progress(await view(user, "tasks"));
  const pool = async (user: string) => results(await view(user, "lottery"));

  return { act, configure, complete, mark, checkIn, draw, revoke, taskView, pool };
}
