import { randomUUID } from "node:crypto";
import { it, expect, vi } from "vitest";
import { type ActivityList, type InternalApi, type SIGNUP_INTERNAL } from "@jiaoji/schema";
import { createActivityTools } from "../src/tools";

function fixture() {
  const userId = randomUUID();
  const owner = { userId, conversationId: randomUUID(), turn: 1 };
  const selected = randomUUID();
  const main = randomUUID();
  const event = { id: selected, admission_id: randomUUID(), ended: false };
  const standing = vi.fn<InternalApi<typeof SIGNUP_INTERNAL>["standing"]>(async () => ({
    standing: { role: "member", participant: true, onsite: false, event },
  }));
  const matchEvent = vi.fn(async () => ({ event_id: main }));
  const list = vi.fn(async (_user: string, _event: string): Promise<ActivityList> => ({
    role: "member",
    participant: true,
    onsite: false,
    items: [],
  }));
  const tools = createActivityTools(
    {
      hosts: async () => {
        throw Error("不应读主办方资料");
      },
    },
    { standing, matchEvent },
    { list },
    () => new Date(),
  );
  const schedule = tools.find((t) => t.definition.name === "activity_schedule")!;
  const ask = (eventId?: string) =>
    schedule.run({ ...owner, eventId }, {}, { emitUi: async () => randomUUID() });
  return { userId, ask, selected, main, event, standing, matchEvent, list };
}

it("现场工具优先用已授权场次，不带场次的旧调用仍用默认活动", async () => {
  const { ask, selected, main, list, userId, matchEvent, standing } = fixture();
  await ask(selected);
  expect(matchEvent).not.toHaveBeenCalled();
  expect(standing).toHaveBeenCalledWith({
    event_id: selected,
    user_id: userId,
    verify_event: true,
  });
  expect(list).toHaveBeenCalledWith(userId, selected, "assistant");
  await ask();
  expect(matchEvent).toHaveBeenCalledTimes(1);
  expect(list).toHaveBeenLastCalledWith(userId, main, "assistant");
});

it("活动结束、无有效入场证明或证明串场，现场工具停止读取，不能转去另一场", async () => {
  const { ask, selected, event, standing, list, matchEvent } = fixture();
  standing.mockResolvedValueOnce({ standing: null });
  await expect(ask(selected)).resolves.toMatchObject({ error: expect.any(String) });
  standing.mockResolvedValueOnce({
    standing: { role: "member", participant: true, onsite: false },
  });
  await expect(ask(selected)).resolves.toMatchObject({ error: expect.any(String) });
  event.ended = true;
  await expect(ask(selected)).resolves.toMatchObject({ error: expect.any(String) });
  event.ended = false;
  await expect(ask(randomUUID())).resolves.toMatchObject({ error: expect.any(String) });
  expect(list).not.toHaveBeenCalled();
  expect(matchEvent).not.toHaveBeenCalled();
});
