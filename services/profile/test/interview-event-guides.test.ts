import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { afterAll, beforeAll, expect, it } from "vitest";
import { academic, interviewEvents } from "./interview-events";

let memory: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => {
  memory = await createTestDb();
}, 60_000);
afterAll(async () => memory?.pg.close());

it("访谈上下文只读本场步骤，不把默认和自定义的板块引导交给模型", async () => {
  const room = interviewEvents(memory.db as unknown as Db);
  const event = room.contexts.get(academic)!;
  const activity_id = randomUUID();
  const button = { target: "schedule" as const, label: "未配日程入口" };
  const guide = {
    headline: "分场日程草案",
    via: "discover" as const,
    focus: [button.target],
    steps: [button],
    button,
  };
  const first = event.profile.phases[0]!;
  const second = { ...first, id: "two", label: "茶歇", goal: "会后交流" };
  event.profile.phases = [
    { ...first, guide },
    {
      ...second,
      guide: { ...guide, focus_ids: [activity_id], button: { ...button, activity_id } },
    },
  ];
  const original = structuredClone(event);
  const context = await room.tool(academic, "profile_get_context");
  expect(context).toMatchObject({
    event: { ...event, profile: { ...event.profile, phases: [first, second] } },
    lens: event.profile.lens,
    lens_kind: "academic",
  });
  for (const value of [guide.headline, button.label, activity_id, '"guide":'])
    expect(JSON.stringify(context)).not.toContain(value);
  expect(event).toEqual(original);
});
