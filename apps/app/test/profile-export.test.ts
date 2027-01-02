import { afterEach, expect, it, vi } from "vitest";
import { ProfileData, type MyHome, type EventSummary } from "@jiaoji/schema";
import {
  confirmPublication,
  homeRelease,
  isOwnerVersion,
  publicationFor,
  sharingScope,
} from "@jiaoji/feature-profile/publication";

const updatedAt = "2031-01-18T02:15:00.000Z";
const event: EventSummary = {
  id: "ec379904-b010-4944-9a5a-c97c403304a1",
  status: "published",
  state: "active",
  code: null,
  title: "纸桥手作",
  starts_at: updatedAt,
  ends_at: null,
  location: "",
  role: "member",
  member_count: 2,
};

it("分享反馈只归本人已入场且指定的活动，未指定且有多场时先选择", () => {
  const second = { ...event, id: "b88f667e-82f1-47aa-9724-d96536d90fc4" };
  expect(sharingScope([event], []).event).toBe(event);
  expect(sharingScope([event, second], []).event).toBeUndefined();
  expect(sharingScope([event, second], [second.id]).event).toBe(second);
  for (const ids of [[second.id], [""], [event.id, event.id], [event.id, second.id]]) {
    expect(sharingScope([event], ids)).toMatchObject({ event: undefined, unavailable: true });
  }
  const denied = [
    ...(["pending", "left", "removed"] as const).map((state) => ({ ...second, state })),
    { ...second, status: "draft" as const },
    { ...second, id: "wrong-id" },
  ];
  for (const item of denied)
    expect(sharingScope([item, event], [item.id])).toEqual({
      options: [event],
      event: undefined,
      unavailable: true,
    });
});
const home: MyHome = {
  id: "bfd3c668-59d0-4958-bf7c-84ed15b7c99a",
  handle: "linhe",
  display_name: "本人私密昵称",
  created_at: updatedAt,
  providers: [],
  has_avatar: false,
  avatar_version: null,
  public_page: true,
  share_path: "/p/linhe",
  profile_published_at: updatedAt,
};

function fixture(view: "owner" | "anyone") {
  const facts = [
    { id: "f_aBcDeFGh", block: "cover", data: { headline: "用地图记录街巷" } },
    { id: "f_aBcDeFGi", block: "about", data: { kind: "bio", text: "私密草稿" }, status: "draft" },
    { id: "f_aBcDeFGj", block: "purpose", data: { statement: "本场的需要" } },
    { id: "f_aBcDeFGk", block: "offers", data: { title: "微信号：sample_test" } },
  ].map((entry) => ({
    text: "示例",
    status: "confirmed",
    source: { kind: "withheld" },
    role: "identity",
    ...entry,
  }));
  const blocks = facts.map(({ id, block }, index) => ({
    id: "b_ABCDE" + (2 + index),
    type: block,
    factIds: [id],
  }));
  return ProfileData.parse({
    schemaVersion: 2,
    owner: { handle: home.handle, displayName: view === "owner" ? home.display_name : "林禾" },
    layout: { template: "manual", blocks },
    facts,
    meta: { view, publishedNo: 3, updatedAt },
  });
}

afterEach(() => vi.unstubAllGlobals());

it("本人下载只传递账号和版本，重取的匿名内容不含草稿、账号昵称、联系方式和场内栏目", async () => {
  const source = homeRelease(home, fixture("owner"))!;
  expect(source).toEqual({ handle: "linhe", updatedAt, publishedNo: 3 });
  const profile = fixture("anyone");
  const request = vi.fn().mockResolvedValue(Response.json({ viewer: "anyone", profile }));
  vi.stubGlobal("fetch", request);
  const current = await confirmPublication(source);
  expect(current?.profile.facts.map((fact) => fact.block)).toEqual(["cover"]);
  expect(current?.data).toMatchObject({ name: "林禾", role: "用地图记录街巷" });
  expect(JSON.stringify(current)).not.toMatch(/私密|本场|微信号|sample_test/);
  expect(request).toHaveBeenCalledWith(
    "/api/profiles/linhe/page",
    expect.objectContaining({ credentials: "omit", cache: "no-store", redirect: "error" }),
  );
});

it("本人关闭公开、旧链接、错账号、草稿或缺本人发布版本时不提供导出入口", () => {
  const owner = fixture("owner");
  expect(isOwnerVersion({ ...home, public_page: false }, owner)).toBe(true);
  expect(isOwnerVersion({ ...home, profile_published_at: null }, owner)).toBe(false);
  expect(isOwnerVersion(home, fixture("anyone"))).toBe(false);
  for (const state of [
    { public_page: false },
    { profile_published_at: null },
    { share_path: "/p/other" },
    { handle: null },
  ])
    expect(homeRelease({ ...home, ...state }, owner)).toBeNull();
  expect(homeRelease(home, fixture("anyone"))).toBeNull();
  expect(homeRelease(home, { ...owner, meta: { ...owner.meta, draftVersion: 3 } })).toBeNull();
  const preview = fixture("anyone");
  preview.meta.draftVersion = 3;
  expect(publicationFor(preview)).toBeNull();
  expect(homeRelease(home, { ...owner, meta: { view: "owner", draftVersion: 3 } })).toBeNull();
  expect(homeRelease(home, { ...owner, owner: { ...owner.owner, handle: "other" } })).toBeNull();
  expect(homeRelease(home, { ...owner, meta: { ...owner.meta, updatedAt: undefined } })).toBeNull();
});

it("长图生成期间撤回、换版、改名或收紧受众时不导出旧图", async () => {
  const release = homeRelease(home, fixture("owner"))!;
  const profile = fixture("anyone");
  const initial = publicationFor(profile)!;
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  for (const patch of [
    { owner: { ...profile.owner, handle: "other" } },
    { meta: { ...profile.meta, publishedNo: 4 } },
    { meta: { ...profile.meta, updatedAt: "2031-02-01T02:15:00.000Z" } },
  ]) {
    request.mockResolvedValueOnce(
      Response.json({ viewer: "anyone", profile: { ...profile, ...patch } }),
    );
    expect(await confirmPublication(release)).toBeNull();
  }
  for (const patch of [
    { owner: { ...profile.owner, displayName: "名字已更换" } },
    { facts: profile.facts.map((fact) => ({ ...fact, audience: "owner" })) },
  ]) {
    request.mockResolvedValueOnce(
      Response.json({ viewer: "anyone", profile: { ...profile, ...patch } }),
    );
    expect(await confirmPublication(initial)).toBeNull();
  }
  request.mockResolvedValueOnce(new Response(null, { status: 404 }));
  expect(await confirmPublication(initial)).toBeNull();
});
