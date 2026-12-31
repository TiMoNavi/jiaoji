import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import type { EventGate } from "@jiaoji/schema";
import { vi } from "vitest";
import { eventMembers } from "../src/db";
import { createSignupModule } from "../src";
import { createSignupApi } from "../src/public";

export const code = "FOLD23";
function published(): EventGate {
  return {
    id: randomUUID(),
    title: "纸艺工作坊",
    status: "published",
    invite_code: code,
    people_visibility: "members",
    join_policy: "open",
    registration_paused: false,
    join_deadline: null,
    ends_at: null,
    capacity: null,
    created_at: "2030-03-10T00:00:00Z",
  };
}

export async function directoryFixture(db: Db, clock?: () => Date) {
  const gate = published();
  const host = randomUUID(),
    guest = randomUUID(),
    waiting = randomUUID(),
    closed = randomUUID();
  const cards = vi.fn(
    async (ids: string[]) =>
      new Map(
        ids.map((id) => [
          id,
          {
            id,
            displayName: "纸桥",
            handle: null,
            avatarUpdatedAt: null,
            status: id === closed ? "deleted" : "active",
          },
        ]),
      ),
  );
  const module = createSignupModule(db, async () => host, "https://paper.invalid", {
    clock,
    events: { gates: async () => ({ events: [gate] }), lockedGate: vi.fn(async () => gate) },
    rosters: { eligibleUsers: async (_tx, _eventId, ids) => ids },
    cards,
  });
  await module.service.found(gate.id, host);
  await db.insert(eventMembers).values(
    [guest, waiting, closed].map((userId) => ({
      userId,
      eventId: gate.id,
      state: userId === waiting ? "pending" : "active",
    })),
  );
  const api = createSignupApi(module.service);
  const people = (user_id: string | null) => api.people({ code, user_id });
  const members = (user_id: string) => api.members({ event_id: gate.id, user_id });
  return { gate, host, guest, waiting, closed, cards, people, members, module, api };
}
