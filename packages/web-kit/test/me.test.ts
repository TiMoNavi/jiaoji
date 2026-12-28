import { expect, test } from "vitest";
import { AUDIENCE_NAME, CONTACT_AUDIENCE_OPTIONS } from "../src/lib/me";

test("联系方式展示范围保留基础名称，可见只加一次", () => {
  expect(AUDIENCE_NAME.connected).toBe("好友");
  expect(CONTACT_AUDIENCE_OPTIONS).toEqual([
    { value: "owner", label: "只有我可见" },
    { value: "connected", label: "好友可见" },
    { value: "event", label: "同一场活动的人可见" },
    { value: "public", label: "所有人可见" },
  ]);
});
