import { ActivityCard, DiscoveryActivityCard } from "@jiaoji/schema";
import { expect, it } from "vitest";
import { selection } from "./fixtures/discovery-layout";

it("发现页四种板块卡只接收公开列，不能直接返回内部版本、作者或名单", () => {
  const types = new Set<string>();
  for (const card of selection()) {
    const { source_version, ...rest } = ActivityCard.parse(card);
    const external = { ...rest };
    if (external.kind === "project") Reflect.deleteProperty(external, "author_id");
    const visible = DiscoveryActivityCard.parse(external);
    types.add(visible.kind);
    expect(visible).toEqual(external);
    for (const extra of [
      { source_version },
      { author_id: null },
      { members: [] },
      { code: "虚构内容" },
    ]) {
      expect(DiscoveryActivityCard.safeParse({ ...external, ...extra }).success).toBe(false);
    }
  }
  expect(types).toEqual(new Set(["team", "project", "session", "task"]));
});
