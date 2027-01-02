import { randomUUID } from "node:crypto";
import { publishedGate } from "./conference";
import type { Db } from "@jiaoji/db";
import type { ActivityView, UpdateActivity } from "@jiaoji/schema";
import { createActivityService, type ActivitySignups } from "../../src/service";

export const recruitment = {
  name: "折线队",
  recruiting: "一起做室内地图",
  gaps: ["路线设计", "定位校准"],
};

function participants() {
  const eventId = randomUUID();
  const host = randomUUID();
  const leader = randomUUID();
  const designer = randomUUID();
  const mapper = randomUUID();
  const guest = randomUUID();
  const admissions = new Map<string, string>(
    [host, leader, designer, mapper, guest].map((id) => [id, randomUUID()]),
  );
  const signups: ActivitySignups = {
    async standing({ event_id, user_id }) {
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
    async roster({ event_id }) {
      if (event_id !== eventId) return { members: [] };
      const members = [...admissions].map(([id, admission_id]) => ({
        id,
        admission_id,
        role: id === host ? ("organizer" as const) : ("member" as const),
      }));
      return { members };
    },
  };
  return { eventId, host, leader, designer, mapper, guest, signups, admissions };
}

function data(view: ActivityView) {
  if (view.kind !== "team") throw new Error("样例缺少组队板块");
  return view.data;
}

function groupService(db: Db, signups: ActivitySignups, now: Date, displayName?: string) {
  return createActivityService(
    db,
    () => new Date(now),
    async (ids) =>
      new Map(
        displayName
          ? ids.map((id) => [
              id,
              { id, displayName, status: "active" as const, handle: null, avatarUpdatedAt: null },
            ])
          : [],
      ),
    signups,
    {
      gates: async ({ event_ids = [] }) => ({ events: event_ids.map(publishedGate) }),
    },
  );
}

export async function teamRoom(db: Db, capacity = 3, displayName?: string) {
  const people = participants();
  const { eventId, host, signups } = people;
  const now = new Date("2030-06-01T07:59:59Z");
  const service = groupService(db, signups, now, displayName);
  const board = await service.create(host, eventId, {
    kind: "team",
    config: { max_size: capacity, closes_at: null },
  });
  let version = board.version;
  async function configure(change: Omit<UpdateActivity, "version">) {
    const result = await service.update(host, eventId, board.id, { version, ...change });
    version = result.version;
    return data(result);
  }
  async function view(userId: string) {
    const result = await service.list(userId, eventId);
    return data(result.items.find((item) => item.id === board.id)!);
  }
  async function act(
    userId: string,
    action: string,
    input: unknown,
    requestId: string = randomUUID(),
  ) {
    return data(
      await service.act(userId, eventId, board.id, { action, input, request_id: requestId }),
    );
  }
  const create = async (userId: string = people.leader) =>
    (await act(userId, "create", recruitment)).my_team_id!;
  const apply = (userId: string, team_id: string, note = "我会画地图") =>
    act(userId, "apply", { team_id, note });
  return { ...people, activityId: board.id, now, configure, view, act, create, apply };
}
