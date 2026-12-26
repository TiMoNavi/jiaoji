import { expect, it } from "vitest";
import { ProfileData } from "@jiaoji/schema";
import { filterProfile, profileForReader } from "../src/index";

const eventId = "11111111-1111-4111-8111-111111111111";
const source = { kind: "user_edit" };
const status = "confirmed";
const page = ProfileData.parse({
  schemaVersion: 2,
  owner: { displayName: "顾岚" },
  layout: {
    template: "manual",
    blocks: [
      { id: "b_aaaaaa", type: "seeking", factIds: ["f_aaaaaaaa"] },
      { id: "b_bbbbbb", type: "offers", factIds: ["f_bbbbbbbb"] },
      { id: "b_cccccc", type: "projects", factIds: ["f_cccccccc"] },
      { id: "b_dddddd", type: "contact", props: { headline: "一起散步" } },
    ],
  },
  facts: [
    {
      id: "f_aaaaaaaa",
      role: "seek",
      block: "seeking",
      text: "临时招募文案",
      data: { title: "临时招募文案" },
      status,
      source,
      eventId,
    },
    {
      id: "f_bbbbbbbb",
      role: "offer",
      block: "offers",
      text: "可协助制图",
      data: { title: "制图", backedBy: ["f_cccccccc"] },
      status,
      source,
    },
    {
      id: "f_cccccccc",
      role: "evidence",
      block: "projects",
      text: "内部地图",
      data: { title: "内部地图", description: "只作示例" },
      audience: "event",
      status,
      source,
    },
  ],
});

it("真实主页的所有视角都去掉旧本场需要；可见供给不能带出本人未授权的经历编号", () => {
  const member = profileForReader(page, { kind: "event", eventId }, { sharedEvent: true });
  const own = profileForReader(page, { kind: "owner" }, { sharedEvent: false });
  const guest = profileForReader(page, { kind: "anyone" }, { sharedEvent: false }, true);
  for (const view of [member, own, guest]) {
    expect(ProfileData.safeParse(view).success).toBe(true);
    expect(JSON.stringify(view)).not.toMatch(/临时招募文案|seeking|f_aaaaaaaa/);
  }
  expect(member.facts[0]?.data.backedBy).toEqual(["f_cccccccc"]);
  expect(JSON.stringify(guest)).not.toMatch(/f_cccccccc|contact|内部地图/);
});

it("以前建立过联系也不能把仅同场的内容带给已离开的人", () => {
  const previous = profileForReader(page, { kind: "connected" }, { sharedEvent: false });
  const current = profileForReader(page, { kind: "connected", eventId }, { sharedEvent: true });
  expect(JSON.stringify(previous)).not.toContain("内部地图");
  expect(JSON.stringify(current)).toContain("内部地图");
});

const mediaId = "99999999-9999-4999-8999-999999999999";
const image = { mediaId, src: "/api/me/profile/media/" + mediaId };
const ownerPage = ProfileData.parse({
  ...page,
  owner: { ...page.owner, avatar: image },
  facts: [
    ...page.facts,
    {
      id: "f_eeeeeeee",
      role: "none",
      block: "gallery",
      status,
      source,
      text: "自用头像",
      data: { image },
      audience: "owner",
    },
    {
      id: "f_ffffffff",
      role: "evidence",
      block: "projects",
      status,
      source,
      text: "可见作品",
      data: { title: "纸桥", image },
      audience: "public",
    },
  ],
  layout: {
    ...page.layout,
    blocks: [...page.layout.blocks, { id: "b_ffffff", type: "projects", factIds: ["f_ffffffff"] }],
  },
});

it("旧版推荐读取本人页面再裁剪时，不返回私有头像、本人图片地址或不可见依据编号", () => {
  const publicView = filterProfile(ownerPage, { kind: "anyone" }, { sharedEvent: false });
  expect(JSON.stringify(publicView)).not.toMatch(
    /f_cccccccc|f_eeeeeeee|\/api\/me\/profile|99999999-/u,
  );
  expect(JSON.stringify(publicView)).toContain("可见作品");
  const original = filterProfile(ownerPage, { kind: "owner" }, { sharedEvent: false });
  expect(original.owner.avatar?.mediaId).toBe(mediaId);
});
