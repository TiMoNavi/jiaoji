import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { outbox, type Db } from "@jiaoji/db";
import { ContentReport, NotificationRequest, type EventGate } from "@jiaoji/schema";
import { createApp } from "@jiaoji/server";
import { expect } from "vitest";
import { createActivityModule } from "../../src";
import type { ActivityFiles, ActivitySignups } from "../../src/service";

const origin = "http://127.0.0.1:14772";
export const project = {
  title: "纸筏航线",
  summary: "在纸上规划路线",
  url: "https://example.invalid/paper",
};
export const recruitment = { name: "手绘小队", recruiting: "想找一位手绘师", gaps: ["拼贴"] };

function event(): EventGate {
  return {
    id: randomUUID(),
    status: "published",
    title: "纸桥同好会",
    invite_code: "PPR345",
    created_at: "2030-02-01T00:00:00Z",
    ends_at: "2030-07-01T00:00:00Z",
    registration_paused: false,
    join_policy: "open",
    people_visibility: "members",
    join_deadline: null,
    capacity: 100,
  };
}

function actors(gate: EventGate) {
  const host = randomUUID(),
    admin = randomUUID(),
    leader = randomUUID();
  const reporter = randomUUID(),
    other = randomUUID(),
    staff = randomUUID();
  const roles = new Map<string, string>(
    [host, admin, leader, reporter, other, staff].map((id) => [id, randomUUID()]),
  );
  const signups: ActivitySignups = {
    async standing({ event_id, user_id }) {
      if (gate.id !== event_id || !roles.has(user_id)) return { standing: null };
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
      return {
        members:
          event_id !== gate.id
            ? []
            : [...roles].map(([id, admission_id]) => ({
                id,
                admission_id,
                role: id === host ? ("organizer" as const) : ("member" as const),
              })),
      };
    },
  };
  return { host, admin, leader, reporter, other, staff, roles, signups };
}

type Application = ReturnType<typeof createApp>["app"];
function requests(app: Application, eventId: string) {
  const root = "/api/events/" + eventId + "/activities/content-reports";
  async function send(user: string, path: string, status: number, body?: unknown) {
    const response = await app.request(root + path, {
      method: body ? "POST" : "GET",
      headers: { Origin: origin, "X-Test-Participant": user, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    expect(response.status).toBe(status);
    expect(response.headers.get("cache-control")).toBe("no-store");
    return response.json();
  }
  const submit = async (user: string, data: unknown) =>
    ContentReport.parse(await send(user, "", 201, data));
  const decide = async (user: string, id: string, data: unknown) =>
    ContentReport.parse(await send(user, "/" + id + "/decision", 200, data));
  return { send, submit, decide };
}

export function moderationRoom(db: Db, files?: ActivityFiles) {
  const gate = event();
  const gates = [gate];
  const people = actors(gate);
  const { id } = gate;
  const now = new Date("2030-06-01T07:00:00Z");
  const module = createActivityModule(
    db,
    async (request) => request.headers.get("X-Test-Participant"),
    origin,
    {
      clock: () => new Date(now),
      events: {
        async gates({ event_ids }) {
          return { events: gates.filter((item) => event_ids?.includes(item.id)) };
        },
        async hosts() {
          throw Error("本场不需要主办方资料");
        },
      },
      signups: { ...people.signups, matchEvent: async () => ({ event_id: id }) },
      files,
      cards: async () => new Map(),
    },
  );
  const { app } = createApp([module.register]);
  const { service, tools } = module;
  return {
    ...people,
    ...requests(app, id),
    gate,
    gates,
    id,
    now,
    ...actions(db, service, id, people.host),
    service,
    tools,
    app,
  };
}

function actions(
  db: Db,
  service: ReturnType<typeof createActivityModule>["service"],
  id: string,
  host: string,
) {
  const create = (kind: "team" | "board" | "contest", links?: Record<string, string>) =>
    service.create(host, id, { kind, links });
  const act = (
    user: string,
    board: string,
    action: string,
    input: unknown = {},
    requestId: string = randomUUID(),
  ) => service.act(user, id, board, { action, input, request_id: requestId });
  const view = async (user: string, board: string) =>
    (await service.list(user, id)).items.find((item) => item.id === board)!;
  async function messages() {
    const rows = await db
      .select()
      .from(outbox)
      .where(and(eq(outbox.topic, "notification.requested"), eq(outbox.key, id)));
    return rows.map((row) => NotificationRequest.parse(row.payload));
  }
  return { create, act, view, messages };
}

export type Room = ReturnType<typeof moderationRoom>;
export const report = (
  target_kind: "project" | "team",
  activity_id: string,
  target_id: string,
) => ({
  request_id: randomUUID(),
  target_kind,
  activity_id,
  target_id,
  reason: "advertising" as const,
});
export const decision = (choice: "hide" | "keep") => ({
  request_id: randomUUID(),
  version: 1,
  decision: choice,
});

export async function makeTeam(room: Room) {
  const { id } = await room.create("team");
  const created = await room.act(room.leader, id, "create", recruitment);
  if (created.kind !== "team" || !created.data.my_team_id) throw Error("未建队");
  return report("team", id, created.data.my_team_id);
}

export async function makeProject(room: Room, teams?: string) {
  const { id } = await room.create("board", teams ? { teams } : {});
  const requestId = randomUUID();
  const submitted = await room.act(room.leader, id, "submit", project, requestId);
  if (submitted.kind !== "board") throw Error("未建项目");
  return { input: report("project", id, submitted.data.entries[0]!.id), requestId };
}
