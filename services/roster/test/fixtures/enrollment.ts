import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import type { EventStatus, JoinPolicy, RosterImport } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { vi } from "vitest";
import { createRosterApi } from "../../src/public";
import { createRosterService, type RosterDeps } from "../../src/service";

export const host = randomUUID();
export const visitor = randomUUID();
export const second = randomUUID();
export const now = "2027-03-08T03:00:00.000Z";
export const past = "2027-03-08T02:00:00.000Z";
export const sheetRow = "虚构林,lin@example.invalid,S001,嘉宾、评委、工作人员";
export const claimEmail = { invite_code: "FOREST", method: "email" } as const;
export const claimStudent = {
  invite_code: "FOREST",
  method: "student",
  student_id: "S001",
} as const;
type State = "active" | "pending" | "left" | "removed";

export function upload(
  methods: RosterImport["methods"] = ["email"],
  admits?: boolean,
  row = sheetRow,
): RosterImport {
  return {
    filename: "fictional.csv",
    content: Buffer.from("name,email,student,duty\n" + row).toString("base64"),
    mapping: { name: "name", email: "email", student: "student_id", duty: "duty" },
    methods,
    informed: true,
    ...(admits === undefined ? {} : { admits }),
  };
}

function signupStandIn(eventId: string) {
  const states = new Map<string, State>();
  const admit = vi.fn<RosterDeps["signups"]["admit"]>(async ({ user_id }) => {
    if (states.get(user_id) === "removed") throw new AppError("forbidden", "已移出");
    states.set(user_id, "active");
    return {};
  });
  const signups: RosterDeps["signups"] = {
    async memberships({ user_id }) {
      const { member } = await signups.membership({ user_id, event_id: eventId });
      return { items: member ? [member] : [] };
    },
    async membership({ user_id, event_id }) {
      const state = states.get(user_id);
      const member = state
        ? { event_id, state, role: "member" as const, duties: [], joined_at: null }
        : null;
      return { member };
    },
    async standing({ user_id }) {
      if (user_id === host)
        return { standing: { role: "organizer", participant: false, onsite: true } };
      if (states.get(user_id) === "active")
        return { standing: { role: "member", participant: true, onsite: false } };
      return { standing: null };
    },
    admit,
  };
  return { states, admit, signups };
}

// 两个虚构账号共用同一个已核验邮箱，用于测试并发认领同一行。
const identity: RosterDeps["identity"] = {
  async digest({ phones, emails }) {
    return { phones: phones.map(() => null), emails: emails.map((value) => value || null) };
  },
  async verified({ user_id }) {
    return { phones: [], emails: user_id === host ? [] : ["lin@example.invalid"] };
  },
  async cards() {
    return { cards: [] };
  },
};

function eventStandIn(
  event: NonNullable<Awaited<ReturnType<RosterDeps["events"]["brief"]>>["event"]>,
) {
  const beginRosterChange = vi.fn<RosterDeps["events"]["beginRosterChange"]>(async () => ({
    token: randomUUID(),
    event: { ...event },
  }));
  const finishRosterChange = vi.fn<RosterDeps["events"]["finishRosterChange"]>(async () => ({}));
  return {
    beginRosterChange,
    finishRosterChange,
    gates: vi.fn<RosterDeps["events"]["gates"]>(async () => ({ events: [] })),
    brief: vi.fn<RosterDeps["events"]["brief"]>(async () => ({ event })),
  };
}

function dependenciesFor(joinPolicy: JoinPolicy) {
  const event = {
    id: randomUUID(),
    title: "虚构松林工作坊",
    ends_at: null as string | null,
    status: "published" as EventStatus,
    join_policy: joinPolicy,
  };
  const { states, admit, signups } = signupStandIn(event.id);
  const events = eventStandIn(event);
  let instant = Date.parse(now);
  const advance = (milliseconds: number) => {
    instant += milliseconds;
  };
  const saveOnboarding = vi.fn<RosterDeps["onboarding"]["saveOnboarding"]>(async ({ data }) => ({
    profile: data,
    updated_at: now,
  }));
  const dependencies: RosterDeps = {
    identity,
    signups,
    events,
    clock: () => new Date(instant),
    attempts: {
      async take() {
        return true;
      },
    },
    onboarding: {
      async onboarding() {
        return { profile: null, updated_at: null };
      },
      saveOnboarding,
    },
  };
  return { dependencies, event, events, advance, signups, saveOnboarding, states, admit };
}

export function enrollmentFixture(
  db: Db,
  joinPolicy: JoinPolicy = "open",
  identityOverrides: Partial<RosterDeps["identity"]> = {},
) {
  const { dependencies, ...fixture } = dependenciesFor(joinPolicy);
  dependencies.identity = { ...dependencies.identity, ...identityOverrides };
  const { event } = fixture;
  const service = createRosterService(db, dependencies);
  const peer = createRosterService(db, dependencies);
  const api = createRosterApi(db);
  const enrollment = () => api.enrollment({ event_id: event.id });
  const configure = (admits: boolean) => service.configure(host, event.id, { admits });
  const importRows = (data = upload()) => service.import(host, event.id, data);
  const overview = () => service.overview(host, event.id);
  return {
    ...fixture,
    clock: dependencies.clock!,
    service,
    peer,
    enrollment,
    configure,
    importRows,
    overview,
  };
}
