import { randomUUID } from "node:crypto";
import { outbox, type Db } from "@jiaoji/db";
import { eq } from "drizzle-orm";
import type { ActivityView, CheckinCode, EventGate, EventRole, ScheduleItem } from "@jiaoji/schema";
import type { CardReader } from "@jiaoji/server";
import { createActivityService, type ActivityFiles, type ActivitySignups } from "../../src/service";

export const owner: string = randomUUID();
export const admin: string = randomUUID();
export const staff: string = randomUUID();
export const guest: string = randomUUID();
export const peer: string = randomUUID();
export const outsider: string = randomUUID();
export const opensAt = Date.parse("2037-03-20T09:00:00+08:00");
export const endsAt = Date.parse("2037-03-20T18:00:00+08:00");

export const drawing: ScheduleItem = {
  id: randomUUID(),
  title: "手绘图谱",
  starts_at: "2037-03-20T09:00:00+08:00",
  ends_at: "2037-03-20T10:00:00+08:00",
  track: "甲场",
  location: "东厅",
  speaker: "陆禾",
  description: "城市中的手绘地图",
};

export const paper: ScheduleItem = {
  ...drawing,
  id: randomUUID(),
  title: "纸桥工作坊",
  track: "乙场",
  location: "西厅",
  speaker: "沈图",
  description: "折纸与结构",
};

const cards: CardReader = async (ids) =>
  new Map(
    ids.map((id) => [
      id,
      {
        id,
        displayName: id === guest ? "陆禾" : "沈图",
        handle: null,
        status: "active",
        avatarUpdatedAt: null,
      },
    ]),
  );

function roster(ids: Set<string>, admissions: ReadonlyMap<string, string>): ActivitySignups {
  return {
    standing: async ({ user_id: id }) => ({
      standing: ids.has(id)
        ? {
            role: [owner, admin].includes(id) ? "organizer" : "member",
            participant: id !== owner,
            onsite: [owner, admin, staff].includes(id),
          }
        : null,
    }),
    roster: async () => ({
      members: [...ids].map((id) => ({
        id,
        role: id === owner ? "organizer" : ("member" as EventRole),
        admission_id: admissions.get(id),
      })),
    }),
  };
}

function operations(service: ReturnType<typeof createActivityService>, id: string) {
  function act(
    by: string,
    board: string,
    action: string,
    input: unknown,
    request: string = randomUUID(),
  ) {
    return service.act(by, id, board, { action, input, request_id: request });
  }
  return {
    act,
    favorite: (by: string, board: string, item: string, on = true) =>
      act(by, board, "favorite", { item_id: item, on }),
    mark: (by: string, board: string, user: string, present = true) =>
      act(by, board, "mark", { user_id: user, present }),
    scan: (by: string, board: string, token: string, request?: string) =>
      act(by, board, "scan", { token }, request),
    code: (by: string, board: string) =>
      service.query(by, id, board, "code") as Promise<CheckinCode>,
    view: async (by: string, board: string) => {
      const { items } = await service.list(by, id);
      const item = items.find((item) => item.id === board);
      if (!item) throw Error("缺少板块");
      return item.data;
    },
    edit: (board: ActivityView, items: ScheduleItem[], by = admin) =>
      service.update(by, id, board.id, { version: board.version, config: { items } }),
    checkin: (schedule?: string, item?: string) =>
      service.create(admin, id, {
        kind: "checkin",
        links: schedule ? { sessions: schedule } : {},
        config: { item_id: item ?? null },
      }),
    schedule: (items = [drawing, paper]) =>
      service.create(admin, id, { kind: "schedule", config: { items } }),
  };
}

export function publishedGate(id: string): EventGate {
  return {
    id,
    title: "纸桥交流会",
    status: "published",
    invite_code: null,
    join_policy: "open",
    people_visibility: "members",
    registration_paused: false,
    join_deadline: null,
    capacity: 125,
    ends_at: null,
    created_at: "2026-10-01T00:00:00Z",
  };
}

export function conference(db: Db, files?: ActivityFiles) {
  const id = randomUUID();
  const members = new Set([owner, admin, staff, guest, peer]);
  const admissions = new Map<string, string>([...members].map((user) => [user, randomUUID()]));
  const signups = roster(members, admissions);
  const gate: EventGate = { ...publishedGate(id), ends_at: new Date(endsAt).toISOString() };
  const time = { millis: opensAt, step: 0 };
  const clock = () => {
    const instant = new Date(time.millis);
    time.millis += time.step;
    return instant;
  };
  const gates = { events: [gate] };
  const events = { gates: async () => gates };
  const service = createActivityService(db, clock, cards, signups, events, files);
  const notices = async () => {
    const rows = await db.select().from(outbox).where(eq(outbox.topic, "notification.requested"));
    return rows
      .map((row) => row.payload)
      .filter((item) => (item as { event_id: string }).event_id === id);
  };
  return {
    id,
    service,
    time,
    members,
    admissions,
    signups,
    gate,
    gates,
    notices,
    ...operations(service, id),
  };
}
