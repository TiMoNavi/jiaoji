import { describe, expect, it } from "vitest";
import { canUsePublishedProfile } from "../src/member-home";

describe("本场找人入口", () => {
  it.each(["available", "history"] as const)("只隐藏画像时仍可按服务端结论进入 %s", (state) => {
    const recommend = { state };
    const profile = { state: "unavailable" } as const;
    const entrances = { profile: false, people: true };
    expect(canUsePublishedProfile({ entrances, recommend, profile })).toBe(true);
    expect(canUsePublishedProfile({ recommend, profile })).toBe(false);
    expect(canUsePublishedProfile({ recommend, profile: { state: "published" } })).toBe(true);
    expect(canUsePublishedProfile({ entrances, recommend, profile: { state: "draft" } })).toBe(
      false,
    );
    expect(
      canUsePublishedProfile({
        entrances: { people: false },
        recommend,
        profile: { state: "published" },
      }),
    ).toBe(false);
  });
  it.each(["locked", "unavailable"] as const)("不能用画像发布状态替代 %s 的核验", (state) => {
    expect(canUsePublishedProfile({ recommend: { state }, profile: { state: "published" } })).toBe(
      false,
    );
  });
});
