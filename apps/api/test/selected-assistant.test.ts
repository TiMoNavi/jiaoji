import { randomUUID } from "node:crypto";
import { createAssistantService } from "@jiaoji/assistant";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { users } from "@jiaoji/identity/db";
import { type ResolvedAssistant, toMcpToolName } from "@jiaoji/schema";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createActivityApi, createActivityModule } from "./support/local/activity";
import { createEventModule, localSignups } from "./support/local/events";
import { createProfileApi } from "./support/local/profile";

const origin = "https://paper.example.invalid";
const host = randomUUID();
const member = randomUUID();
let storage: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  storage = await createTestDb();
  db = storage.db as unknown as Db;
  await db.insert(users).values([
    { id: host, displayName: "纸船主办" },
    { id: member, displayName: "虚构的折纸学员" },
  ]);
}, 60_000);
afterAll(async () => storage?.pg.close());

function workshop() {
  const authenticate = async () => null;
  const events = createEventModule(db, authenticate, origin).service;
  const signups = localSignups(db);
  const activity = createActivityModule(db, authenticate, origin, { signups });
  const assistants = createAssistantService(db, {
    signups,
    profiles: createProfileApi(db),
    activities: createActivityApi(db, signups),
    tools: activity.tools,
  }).api;
  const resolve = async (event_id?: string) => {
    const { assistant } = await assistants.resolve({
      preset: "people",
      user_id: member,
      purpose: "activity",
      event_id,
    });
    return assistant;
  };
  const ask = (assistant: ResolvedAssistant) =>
    assistants.call({
      ...assistant,
      owner: {
        userId: member,
        conversationId: randomUUID(),
        turn: 1,
        eventId: assistant.event_id!,
      },
      namespace: "activity",
      name: toMcpToolName("activity.schedule"),
      input: { when: "all" },
    });
  return { events, signups, activity, assistants, resolve, ask };
}

async function admit({ events, activity }: ReturnType<typeof workshop>, title: string) {
  const starts_at = new Date(Date.now() + 86_400_000).toISOString();
  const draft = await events.create(host, {
    title,
    description: "两场虚构的折纸工作坊",
    location: "纸艺馆",
    kind: "hackathon",
    join_policy: "approval",
    starts_at,
    ends_at: new Date(Date.now() + 90_000_000).toISOString(),
  });
  const event = await events.publish(host, draft.id);
  await events.join(member, event.code!);
  await events.setMember(host, event.id, member, "approve");
  const item = {
    id: randomUUID(),
    title,
    starts_at,
    ends_at: null,
    track: "",
    location: "",
    speaker: "",
    description: "",
  };
  await activity.service.create(host, event.id, { kind: "schedule", config: { items: [item] } });
  return { id: event.id, title };
}

it("同时在两场时打开另一场问日程，只给该场内容，移出后不回退默认活动", async () => {
  const scenario = workshop();
  const { events, signups, assistants, resolve, ask } = scenario;
  const workshops = [await admit(scenario, "纸船展演"), await admit(scenario, "纸桥工坊")];
  const fallback = await resolve();
  const primary = workshops.find((workshop) => workshop.id === fallback.event_id)!;
  const other = workshops.find((workshop) => workshop.id !== primary.id)!;
  await expect(ask(fallback)).resolves.toMatchObject({
    denied: null,
    output: { value: { items: [{ title: primary.title }] } },
  });
  const current = vi.spyOn(signups, "currentEvent");
  const matched = vi.spyOn(signups, "matchEvent");
  await expect(
    assistants.matchEnabled({
      user_id: member,
      event_id: other.id,
      selected_event: true,
      include_activity: true,
    }),
  ).resolves.toEqual({ enabled: false, activity: true, people_enabled: false });
  const selected = await resolve(other.id);
  expect(selected).toMatchObject({ event_id: other.id, selected_event: true, enabled: true });
  await expect(ask(selected)).resolves.toMatchObject({
    denied: null,
    output: { value: { items: [{ title: other.title }] } },
  });
  await events.setMember(host, other.id, member, "remove");
  await expect(ask(selected)).resolves.toMatchObject({ denied: expect.any(String), output: null });
  await expect(resolve(other.id)).resolves.toMatchObject({ enabled: false, reviewable: false });
  expect(matched).not.toHaveBeenCalled();
  expect(current).not.toHaveBeenCalled();
}, 30_000);
