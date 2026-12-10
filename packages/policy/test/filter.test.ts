import { describe, expect, it } from "vitest";
import { ProfileData } from "@jiaoji/schema";
import { filterProfile } from "../src/index";

const EVENT = "11111111-1111-4111-8111-111111111111";

const profile = ProfileData.parse({
  schemaVersion: 2,
  owner: { displayName: "测试" },
  layout: {
    template: "card",
    blocks: [
      { id: "b_cvr234", type: "cover", factIds: ["f_aaaaaaaa"] },
      { id: "b_sk2345", type: "seeking", factIds: ["f_bbbbbbbb"] },
      { id: "b_ct2345", type: "contact", props: { headline: "来聊聊" } },
    ],
  },
  facts: [
    {
      id: "f_aaaaaaaa",
      role: "identity",
      block: "cover",
      text: "做硬件的独立开发者",
      data: { headline: "做硬件的独立开发者" },
      source: { kind: "user_edit" },
      status: "confirmed",
    },
    {
      id: "f_bbbbbbbb",
      role: "seek",
      block: "seeking",
      text: "找一位懂 ESP32 的队友",
      data: { title: "找一位懂 ESP32 的队友" },
      audience: "event",
      eventId: EVENT,
      source: { kind: "interview", turn: 3 },
      status: "confirmed",
    },
  ],
});

describe("filterProfile", () => {
  it("访客看不到本场想找，空积木被隐藏，contact 保留", () => {
    const v = filterProfile(
      profile,
      { kind: "anyone" },
      { ownerAgeBand: "adult", sharedEvent: false },
    );
    expect(v.facts.map((f) => f.id)).toEqual(["f_aaaaaaaa"]);
    expect(v.layout.blocks.map((b) => b.type)).toEqual(["cover", "contact"]);
    expect(v.meta.view).toBe("anyone");
    expect(ProfileData.safeParse(v).success).toBe(true);
  });

  it("同场成员通过活动入口能看到本场想找", () => {
    const v = filterProfile(
      profile,
      { kind: "event", eventId: EVENT },
      { ownerAgeBand: "adult", sharedEvent: true },
    );
    expect(v.layout.blocks.map((b) => b.type)).toEqual(["cover", "seeking", "contact"]);
  });
});
