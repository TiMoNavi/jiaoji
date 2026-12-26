import { afterEach, expect, it, vi } from "vitest";
import { ProfileData } from "@jiaoji/schema";
import { publicShareCard } from "@jiaoji/feature-profile/profile-data";
import { publishProfile } from "@jiaoji/feature-profile/use-draft";
import { CONTACT_AUDIENCE_OPTIONS } from "@jiaoji/web-kit/lib/me";

const visitor = ProfileData.parse({
  schemaVersion: 2,
  owner: { displayName: "林禾", handle: "linhe" },
  layout: {
    template: "manual",
    blocks: [{ id: "b_ABCDEF", type: "cover", factIds: ["f_aBcDeFGh"] }],
  },
  facts: [
    {
      id: "f_aBcDeFGh",
      role: "identity",
      block: "cover",
      text: "用地图记录街巷",
      data: { headline: "用地图记录街巷", greeting: "你好" },
      status: "confirmed",
      source: { kind: "user_edit" },
    },
  ],
  meta: { view: "anyone" },
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([
  [false, true, false],
  [true, false, false],
  [true, true, true],
] as const)("本次选择 %s，服务端确认 %s 时允许公开 %s", async (choice, confirmed, visible) => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json({ public_page: confirmed, public_profile: visitor }));
  vi.stubGlobal("fetch", request);
  const result = await publishProfile(choice);
  expect(request.mock.calls[0]).toEqual([
    "/api/me/profile/publish",
    expect.objectContaining({ method: "POST", body: JSON.stringify({ public_page: choice }) }),
  ]);
  expect(result.public_page).toBe(visible);
  expect(result.public_profile).toEqual(visible ? visitor : null);
});

it("分享卡只用访客版，未公开、本人视图与缺主页地址时不提供分享", () => {
  const card = publicShareCard(visitor);
  expect(card?.path).toBe("/p/linhe");
  expect(card?.data.role).toBe("用地图记录街巷");
  expect(publicShareCard(null)).toBeNull();
  expect(publicShareCard({ ...visitor, meta: { view: "owner" } })).toBeNull();
  expect(publicShareCard({ ...visitor, owner: { displayName: "林禾" } })).toBeNull();
});

it("仅自己可见、仅同场、草稿和隐藏栏目都不能进分享图", () => {
  const source = structuredClone(visitor);
  const fact = source.facts[0];
  const block = source.layout.blocks[0];
  for (const change of [
    { audience: "owner" as const },
    { status: "draft" as const },
    { eventId: "234a7cc0-9c7f-4692-b6e0-5e6f89e75a8e" },
  ]) {
    const image = publicShareCard({ ...source, facts: [{ ...fact, ...change }] });
    expect(image?.data.role).toBe("");
  }
  block.hidden = true;
  expect(publicShareCard(source)?.data.role).toBe("");
});

it("联系方式受众按条选择，包含互相同意后和仅自己可见", () => {
  expect(CONTACT_AUDIENCE_OPTIONS.map(({ value }) => value)).toEqual([
    "owner",
    "connected",
    "event",
    "public",
  ]);
});
