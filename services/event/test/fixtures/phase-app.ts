import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createApp } from "@jiaoji/server";
import { createEventModule, type EventAuthentication } from "../../src/index";
import type { EventSignups } from "../../src/service";
import type { PlazaSignups } from "../../src/plaza/runtime";

export const owner: string = randomUUID();
export const peer: string = randomUUID();
export const admin: string = randomUUID();
const origin = "https://studio.example";
const session: EventAuthentication = async (req) => req.headers.get("x-person");
const unexpected = async (): Promise<never> => {
  throw new Error("不应调用聊天");
};

const signups: EventSignups = {
  membership: async ({ event_id, user_id }) => ({
    member: ![owner, peer, admin].includes(user_id)
      ? null
      : {
          event_id,
          role: user_id === owner ? "organizer" : "member",
          state: "active",
          joined_at: null,
          duties: user_id === admin ? ["admin"] : [],
        },
  }),
  memberships: async () => ({ items: [] }),
  roles: async () => ({ roles: [] }),
  counts: async () => ({ items: [] }),
  organizers: async () => ({ ids: [owner] }),
  found: async () => ({}),
  drop: async () => ({}),
  admitPending: async () => ({}),
};

type EnrollmentOptions = {
  cards?: Parameters<typeof createEventModule>[3]["cards"];
  membership?: EventSignups["membership"];
  standing?: PlazaSignups["standing"];
  objects?: Parameters<typeof createEventModule>[3]["objects"];
  activities?: Parameters<typeof createEventModule>[3]["activities"];
  found?: EventSignups["found"];
  rosters?: Parameters<typeof createEventModule>[3]["rosters"];
  counts?: EventSignups["counts"];
  fillWaitlist?: EventSignups["fillWaitlist"];
  noticeMembers?: EventSignups["noticeMembers"];
  memberships?: EventSignups["memberships"];
};

export function phaseServer(db: Db, clock: () => Date, options: EnrollmentOptions = {}) {
  const module = createEventModule(db, session, origin, {
    clock,
    activities: options.activities,
    objects: options.objects,
    signups: {
      ...signups,
      ...(options.standing && { standing: options.standing }),
      membership: options.membership ?? signups.membership,
      found: options.found ?? signups.found,
      counts: options.counts ?? signups.counts,
      fillWaitlist: options.fillWaitlist ?? (async () => {}),
      noticeMembers: options.noticeMembers ?? (async () => []),
      memberships: options.memberships ?? signups.memberships,
    },
    rosters: options.rosters ?? { enrollment: unexpected },
    cards: options.cards ?? (async () => new Map()),
  });
  const app = createApp([module.register]).app;
  const call = async (who: string, method: string, path: string, body?: unknown) =>
    app.request(origin + "/api/events" + (path ? "/" + path : ""), {
      method,
      headers: { origin, "Content-Type": "application/json", "x-person": who },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  return { call, service: module.service, plaza: module.plaza };
}
