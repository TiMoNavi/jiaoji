import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import {
  archivedSchemas,
  ACTIVITY_BLOCKS,
  DOMAIN_EVENTS,
  EventKind,
  EventTemplateId,
  exportAllJsonSchemas,
  extensionReadTools,
  LiveChange,
  PhaseGuide,
  toJsonSchema,
} from "../src";

it("公共归档只说明格式，运行时工具仍严格按当下的已安装目录校验", () => {
  const files = archivedSchemas(exportAllJsonSchemas());
  expect(files["event-profile.schema.json"]).toMatchObject({
    $defs: { EventKind: { pattern: "^[a-z][a-z0-9_]{1,31}$" } },
  });
  expect(toJsonSchema(EventKind)).toMatchObject({
    $defs: { EventKind: { enum: EventKind.options } },
  });
  for (const schema of [EventKind, EventTemplateId, PhaseGuide.shape.button.shape.target])
    expect(schema.safeParse("unknown_not_installed_2026").success).toBe(false);
});

it("每个扩展读取工具仍有完整在线契约，说明、名称和导出一一对应", () => {
  const expected = ACTIVITY_BLOCKS.filter((item) => item.engine !== "native")
    .flatMap((item) => item.ai.map((a) => a.tool))
    .sort();
  expect(extensionReadTools.map((tool) => tool.name).sort()).toEqual(expected);
  const all = exportAllJsonSchemas();
  const archived = archivedSchemas(all);
  expect(Object.keys(all.files).length).toBe(Object.keys(archived).length + expected.length);
  for (const tool of extensionReadTools) {
    expect(all.files["mcp/" + tool.name + ".json"]).toMatchObject({
      name: tool.name,
      inputSchema: toJsonSchema(tool.input, "input"),
      outputSchema: toJsonSchema(tool.output),
      sideEffect: "none",
    });
  }
});

it("后台只收到重读范围，变更事件不接受身份、票数、答案或操作名称", () => {
  const activity_id = randomUUID();
  const event_id = randomUUID();
  const message = { scope: "activity", activity_id };
  expect(LiveChange.parse(message)).toEqual(message);
  expect(LiveChange.safeParse({ scope: "activity" }).success).toBe(false);
  expect(LiveChange.safeParse({ scope: "enrollment", activity_id }).success).toBe(false);
  for (const extra of [
    { user_id: randomUUID() },
    { votes: 7 },
    { answer: "一" },
    { action: "save" },
  ]) {
    expect(LiveChange.safeParse({ ...message, ...extra }).success).toBe(false);
    expect(
      DOMAIN_EVENTS["activity.instance.changed"].safeParse({ event_id, activity_id, ...extra })
        .success,
    ).toBe(false);
    expect(DOMAIN_EVENTS["event.settings.changed"].safeParse({ event_id, ...extra }).success).toBe(
      false,
    );
    expect(DOMAIN_EVENTS["event.duties.changed"].safeParse({ event_id, ...extra }).success).toBe(
      false,
    );
  }
});
