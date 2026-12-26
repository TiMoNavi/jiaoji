import { expect, it } from "vitest";
import { ProfileData } from "@jiaoji/schema";
import { profileForReader } from "../src/index";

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
