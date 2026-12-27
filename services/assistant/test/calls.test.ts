import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import type { Db } from "@jiaoji/db";
import { toMcpToolName } from "@jiaoji/schema";
import { createAssistantService } from "../src/service";

afterEach(() => {
  vi.restoreAllMocks();
});

function activeEvent() {
  const eventId = randomUUID();
  const record = vi.fn(async (_entry: unknown) => undefined);
  const database = {
    insert: () => ({ values: record }),
    select: () => ({ from: () => ({ where: async () => [] }) }),
  };
  const standing = vi.fn(async () => ({
    standing: { role: "member" as const, participant: true, onsite: false },
  }));
  const run = vi.fn(async () => ({ found: false }));
  const name = toMcpToolName("match.event_info");
  let millis = 0;
  const { api } = createAssistantService(database as unknown as Db, {
    signups: {
      matchEvent: async () => ({ event_id: eventId }),
      currentEvent: async () => ({ event_id: eventId }),
      standing,
    },
    activities: { enabledKinds: async () => ({ kinds: [] }) },
    profiles: { publishedUserIds: async ({ ids }) => ({ ids, public_ids: [] }) },
    tools: [{ namespace: "match", definition: { name, inputSchema: { type: "object" } }, run }],
    clock: () => new Date((millis += 15)),
  });
  const owner = { userId: randomUUID(), conversationId: randomUUID(), turn: 1 };
  async function ask() {
    const { assistant } = await api.resolve({ user_id: owner.userId, preset: "people" });
    return api.call({
      ref: assistant.ref,
      event_id: assistant.event_id,
      owner,
      namespace: "match",
      name,
      input: { question: "活动地点在哪里？" },
    });
  }
  return { record, eventId, run, ask };
}

it("当前成员调用获准工具，记录只保存调用摘要", async () => {
  const { record, eventId, run, ask } = activeEvent();
  await expect(ask()).resolves.toMatchObject({
    denied: null,
    output: { value: { found: false }, placeholders: [] },
  });
  expect(run).toHaveBeenCalledTimes(1);
  expect(record).toHaveBeenCalledWith({
    assistant: "preset:people",
    eventId,
    conversationId: expect.any(String),
    capability: "event.info",
    tool: "match.event_info",
    outcome: "ok",
    durationMs: 15,
    createdAt: new Date(30),
  });
});

it("调用失败仍记录耗时并向上返回原始失败", async () => {
  const { record, run, ask } = activeEvent();
  const error = new Error("模拟工具暂时不可用");
  run.mockRejectedValueOnce(error);
  await expect(ask()).rejects.toBe(error);
  expect(record).toHaveBeenCalledWith(
    expect.objectContaining({ outcome: "failed", durationMs: 15 }),
  );
});

it("记录失败不重复调用工具，不丢失成功结果", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const { record, run, ask } = activeEvent();
  record.mockRejectedValueOnce(new Error("模拟写入失败"));
  await expect(ask()).resolves.toMatchObject({
    denied: null,
    output: { value: { found: false }, placeholders: [] },
  });
  expect(run).toHaveBeenCalledTimes(1);
  expect(warn).toHaveBeenCalledWith("能力调用记录写入失败");
});
