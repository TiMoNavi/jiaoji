import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import type * as Schema from "@jiaoji/schema";
import { newFactId, ProfileCandidate, type EventTemplateId } from "@jiaoji/schema";
import { eventNeed, eventProfiles } from "../src/discovery/quotable";
import { createMatchModels } from "../src/models";
import { matchContext } from "../src/types";
import { modelText } from "../src/verify";
import { happening, recordedChat, scenes } from "./fixtures/match-context";

// 在原来没有此开关的配置上试装，不改共享模板，也不发模型请求。
vi.mock("@jiaoji/schema", async (original) => {
  const schema = await original<typeof Schema>();
  return {
    ...schema,
    eventTemplate(id: EventTemplateId) {
      const preset = schema.eventTemplate(id);
      return id === "casual" ? { ...preset, omitCommercialIntent: true } : preset;
    },
  };
});

const text = "打算采购三台导览设备";
const record = { id: newFactId(), role: "identity", block: "about", text };
const profile = ProfileCandidate.parse({
  user_id: randomUUID(),
  pub_no: 9,
  cite: [record],
  rank: [record],
});
const need = { id: randomUUID(), version: 1, text, category: null };
const signals = { cite: [need], rank: [need], hasPrivate: false };
it.each(["forum", "casual"] as const)(
  "原配置和新增同规则的 %s 都屏蔽交易资料",
  async (template) => {
    const event = happening(scenes.find((row) => row.template === template)!);
    const context = matchContext(event);
    const input = eventProfiles(event, profile, new Map([[profile.user_id, profile]]));
    expect(input.viewer.cite).toEqual([]);
    expect(input.people.get(profile.user_id)?.cite).toEqual([]);
    expect(input.viewer.rank).toEqual([record]);
    expect(eventNeed(event, signals)).toEqual({ ...signals, cite: [], hasPrivate: true });
    expect(modelText(text, context)).toBe("");
    const { sent, chat } = recordedChat();
    await createMatchModels(chat).understand("找导览设计师", context);
    expect(sent[0]?.system).toContain("不推断或透露交易计划");
  },
);
it("不覆盖其他活动的可引用选项", () => {
  const event = happening(scenes[1]!);
  expect(eventNeed(event, signals)).toEqual(signals);
  expect(modelText(text, matchContext(event))).toBe(text);
});
