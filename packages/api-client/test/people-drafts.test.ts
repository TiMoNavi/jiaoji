import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { newFactId } from "@jiaoji/schema";
import { draftApplication, draftStories, readSkillChart } from "../src";

afterEach(() => {
  vi.unstubAllGlobals();
});
const event_id = randomUUID();
const target_id = randomUUID();

it("申请草稿只能发给独立起草端，不提交真实申请", async () => {
  const reference = { event_id, target_id, recommendation_id: randomUUID(), variant: 1 };
  const reply = { message: "我在做手环，想请教蓝牙测距。", mine: "做手环", theirs: "蓝牙测距" };
  const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json(reply));
  vi.stubGlobal("fetch", request);
  await expect(draftApplication(reference)).resolves.toEqual(reply);
  expect(request).toHaveBeenCalledTimes(1);
  const [url, options] = request.mock.calls[0]!;
  expect(url).toBe("/api/conversations/drafts/application");
  expect(JSON.parse(String(options?.body))).toEqual(reference);
  expect(options?.signal).toBeDefined();
});

it("材料变化或混入其他经历时不能提交为原草稿的短句", async () => {
  const fact_id = newFactId();
  const input = { draft_version: 5, fact_ids: [fact_id] };
  const item = { fact_id, rev: 1, text: "室内导航调试" };
  const result = { draft_version: 5, items: [item] };
  for (const changed of [
    { draft_version: 6 },
    { items: [{ ...item, fact_id: newFactId() }] },
    { items: [item, item] },
  ]) {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ ...result, ...changed })));
    await expect(draftStories(input)).rejects.toMatchObject({ code: "conflict" });
  }
});

it("查图表只交查询引用，目标或视图变化时不渲染", async () => {
  const args = {
    kind: "person" as const,
    event_id,
    person_id: target_id,
    conversation_id: randomUUID(),
  };
  const chart = {
    kind: "person",
    people: [{ id: target_id, name: "乔木", self: false }],
    rows: [],
  };
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(chart))
    .mockResolvedValueOnce(Response.json({ ...chart, kind: "event" }))
    .mockResolvedValueOnce(
      Response.json({ ...chart, people: [{ ...chart.people[0], id: randomUUID() }] }),
    );
  vi.stubGlobal("fetch", request);
  await expect(readSkillChart(args)).resolves.toEqual(chart);
  expect(request.mock.calls[0]?.[0]).toBe("/api/conversations/" + args.conversation_id + "/skills");
  await expect(readSkillChart(args)).rejects.toMatchObject({ code: "unavailable" });
  await expect(readSkillChart(args)).rejects.toMatchObject({ code: "unavailable" });
});
