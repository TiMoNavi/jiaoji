import type * as schema from "@jiaoji/schema";
import { expect, it, vi } from "vitest";
import { read, scene } from "./member-home-samples";

// 仅替换本文件的目录清单，模拟新引擎已安装但本场没有添加任何实例。
vi.mock("@jiaoji/schema", async (importOriginal) => {
  const source = await importOriginal<typeof schema>();
  const extra = ["records", "external", "automation"].map((engine) => ({
    ...source.ACTIVITY_BLOCKS[0]!,
    kind: "future_" + engine,
    engine,
    pages: ["member", "settings"],
  }));
  return { ...source, ACTIVITY_BLOCKS: [...source.ACTIVITY_BLOCKS, ...extra] };
});

it.each([true, false])("新引擎不为旧活动添加占位，现场服务可用 %s", async (available) => {
  const { sources } = scene();
  if (!available)
    sources.activities.home = async () => {
      throw new Error("现场暂不可用");
    };
  const home = await read(sources);
  expect(home.slots.map((slot) => slot.kind)).toEqual([
    "schedule",
    "checkin",
    "team",
    "board",
    "contest",
    "tasks",
    "lottery",
    "plaza",
  ]);
  expect(
    home.slots.slice(0, 7).every((slot) => slot.status === (available ? "closed" : "unavailable")),
  ).toBe(true);
  expect(JSON.stringify(home)).not.toContain("future_");
});
