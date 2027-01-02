import { expect } from "vitest";

export function expectEnrollmentEvents(
  messages: readonly { topic: string; payload: unknown }[],
  eventId: string,
  member: string,
) {
  const joins = messages.filter((row) => row.topic !== "event.settings.changed");
  expect(joins.map((row) => row.topic)).toEqual(["event.member.changed"]);
  expect(joins[0]?.payload).toEqual({ event_id: eventId, user_id: member, state: "active" });
  const updates = messages.filter((row) => row.topic === "event.settings.changed");
  expect(updates.map((row) => row.payload)).toEqual([{ event_id: eventId }]);
}
