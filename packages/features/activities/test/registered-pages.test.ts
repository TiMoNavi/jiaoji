import { describe, it, expect } from "vitest";
import { ACTIVITY_BLOCKS, type ActivityKind } from "@jiaoji/schema";
import { loadPages } from "../src/module-pages";
import { displayOf } from "../src/module-view";
import { brief, labels } from "../src/manage/model";
import { connectedTo, nextLinks } from "../src/resource-links";
import type { Lottery, Tasks } from "../src/activity-types";

const base = { title: "周末小奖", id: "a", version: 1, open: true };
const prize: Lottery = {
  ...base,
  kind: "lottery",
  links: { completions: "b" },
  config: { prizes: [], min_tasks: 1 },
  data: { eligible: false, eligibility_reasons: [], winners: [] },
};
const list: Tasks = {
  ...base,
  id: "b",
  title: "沿河走",
  links: {},
  kind: "tasks",
  config: { tasks: [], closes_at: null },
  data: { done: {} },
};

describe("按板块说明装入前台和管理页", () => {
  const nativeBlocks = ACTIVITY_BLOCKS.filter((block) => block.engine === "native");

  it("至少有一个在册原生板块", () => {
    expect(nativeBlocks.length).toBeGreaterThan(0);
  });
  it.each(nativeBlocks)("原生板块 $kind 有两种页面、标题和概况", async (item) => {
    const kind = item.kind as ActivityKind;
    const screens = await loadPages(kind);
    expect(typeof screens.Member).toBe("function");
    expect(typeof screens.Settings).toBe("function");
    expect(labels[kind]).toBe(item.title);
    expect(typeof displayOf(kind).brief).toBe("function");
  });
  it("只列本次关联且开放的入口，同类两场可分别打开", () => {
    const other = { ...prize, id: "next", title: "收官小奖" };
    const mixes = [
      list,
      prize,
      other,
      { ...prize, open: false, id: "closed" },
      { ...prize, links: { completions: "else" } },
    ];
    expect(nextLinks([list, prize], list.id)).toEqual([{ item: prize, label: "查看抽奖资格" }]);
    expect(nextLinks(mixes, list.id)).toEqual([
      { item: prize, label: "周末小奖 · 查看抽奖资格" },
      { item: other, label: "收官小奖 · 查看抽奖资格" },
    ]);
    expect(connectedTo(mixes, prize, "completions")).toEqual(list);
    expect(connectedTo([{ ...list, open: false }], prize, "completions")).toBeUndefined();
    expect(connectedTo([{ ...prize, id: "b" }], prize, "completions")).toBeUndefined();
    expect(brief(prize)).toBe("0 人中奖");
  });
});
