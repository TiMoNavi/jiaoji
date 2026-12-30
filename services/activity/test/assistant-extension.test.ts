import type * as Catalog from "../../../packages/schema/src/generated/extensions/catalog";
import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import type { ActivityView, ActivityKind } from "@jiaoji/schema";
import { createActivityTools } from "../src/tools";

vi.mock("../../../packages/schema/src/generated/extensions/catalog", async (importOriginal) => {
  const original = await importOriginal<typeof Catalog>();
  const kind = "walkmap";
  const entry = {
    capability: "activity.walkmap",
    tool: "activity.walkmap",
    audience: "member",
    label: "步行地图",
    description: "公开的集合地点",
    read: "published",
  };
  return {
    ...original,
    blockData: {
      ...original.blockData,
      [kind]: {
        ...original.blockData[original.nativeIds[0]!],
        kind,
        engine: "records",
        ai: [entry],
      },
    },
    activityIds: [...original.activityIds, kind],
    additionalIds: [...original.additionalIds, kind],
  };
});

const source = vi.hoisted(() => ({ read: undefined as (() => unknown) | undefined }));
vi.mock("../src/service/states", () => ({ moduleOf: () => ({ assistantData: source.read }) }));

const walkmap = "walkmap" as ActivityKind;
function extension() {
  const hidden = "地图后台草稿";
  const item = {
    id: randomUUID(),
    kind: walkmap,
    open: true,
    title: "步行路线",
    version: 1,
    config: { draft: hidden },
    data: { ownerOnly: hidden },
    links: {},
  } as unknown as ActivityView;
  const tools = createActivityTools(
    {
      hosts: async () => {
        throw Error("不应读取主办方");
      },
    },
    { matchEvent: async () => ({ event_id: randomUUID() }) },
    { list: async () => ({ role: "organizer", participant: true, onsite: true, items: [item] }) },
    () => new Date(),
  );
  const tool = tools.find((tool) => tool.definition.name === "activity_walkmap");
  const read = (activitySources?: ActivityKind[]) =>
    tool!.run(
      { userId: randomUUID(), conversationId: randomUUID(), turn: 1, activitySources },
      {},
      { emitUi: async () => randomUUID() },
    );
  return { tool, read, item, hidden };
}

it("只有声明没有读取实现时，清单中不提供新工具", () => {
  source.read = undefined;
  expect(extension().tool).toBeUndefined();
});

it("新板块只有明确获准时才给出公开摘要，联系方式脱敏，不传管理字段", async () => {
  const project = vi.fn(() => ({
    items: [{ title: "北门集合", detail: "联系 bridge@example.invalid" }],
  }));
  source.read = project;
  const { tool, read, item, hidden } = extension();
  expect(tool?.auditName).toBe("activity.walkmap");
  expect(await read()).toEqual({ items: [] });
  expect(await read([])).toEqual({ items: [] });
  expect(project).not.toHaveBeenCalled();
  const value = await read([walkmap]);
  expect(value).toEqual({ items: [{ title: "北门集合", detail: "联系 [邮箱]" }] });
  expect(JSON.stringify(value)).not.toContain(hidden);
  item.open = false;
  expect(await read([walkmap])).toEqual({ items: [] });
  expect(project).toHaveBeenCalledTimes(1);
});

it("读取实现夹带其他字段时不交付整份资料", async () => {
  source.read = () => ({ items: [{ title: "北门集合", detail: "集合时间", draft: "私密笔记" }] });
  const answer = await extension().read([walkmap]);
  expect(answer).toEqual({ error: expect.any(String) });
  expect(JSON.stringify(answer)).not.toContain("私密笔记");
});
