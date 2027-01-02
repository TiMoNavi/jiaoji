import { describe, expect, it } from "vitest";
import { CanvasOp, Fact, ProfileData, ProposeInput, SourceRef } from "@jiaoji/schema";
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

describe("公开版的出处", () => {
  it("访客和同场版不含原始材料或访谈出处，隐去来源的事实不能再作为写入输入", () => {
    const draft = structuredClone(profile);
    const source = {
      kind: "link" as const,
      materialId: EVENT,
      url: "https://private.example.com/resume",
    };
    draft.facts[0]!.source = source;
    const shared = filterProfile(draft, { kind: "event", eventId: EVENT }, { sharedEvent: true });
    const visitor = filterProfile(draft, { kind: "anyone" }, { sharedEvent: false });
    for (const page of [shared, visitor]) {
      expect(ProfileData.safeParse(page).success).toBe(true);
      expect(page.facts.every((fact) => fact.source.kind === "withheld")).toBe(true);
      expect(JSON.stringify(page)).not.toMatch(/private.example|materialId|turn/);
    }
    const fact = visitor.facts[0]!;
    expect(Fact.safeParse(fact).success).toBe(false);
    expect(CanvasOp.safeParse({ op: "fact.upsert", fact }).success).toBe(false);
    expect(SourceRef.safeParse(fact.source).success).toBe(false);
    const add = {
      op: "add",
      origin: "material",
      text: fact.text,
      block: fact.block,
      value: fact.data,
    };
    expect(ProposeInput.safeParse({ ops: [{ ...add, src: source }] }).success).toBe(true);
    expect(ProposeInput.safeParse({ ops: [{ ...add, src: fact.source }] }).success).toBe(false);
    expect(
      filterProfile(draft, { kind: "owner" }, { sharedEvent: false }).facts[0]?.source,
    ).toEqual(source);
  });
});

describe("filterProfile", () => {
  it("访客看不到本场想找，空积木被隐藏，contact 保留", () => {
    const v = filterProfile(profile, { kind: "anyone" }, { sharedEvent: false });
    expect(v.facts.map((f) => f.id)).toEqual(["f_aaaaaaaa"]);
    expect(v.layout.blocks.map((b) => b.type)).toEqual(["cover", "contact"]);
    expect(v.meta.view).toBe("anyone");
    expect(ProfileData.safeParse(v).success).toBe(true);
  });

  it("隐藏栏目的内容不会留在访客收到的原始数据里", () => {
    const draft = structuredClone(profile);
    draft.layout.blocks[0]!.hidden = true;
    const visitor = filterProfile(draft, { kind: "anyone" }, { sharedEvent: false });
    expect(visitor.facts).toEqual([]);
    expect(JSON.stringify(visitor)).not.toContain("做硬件的独立开发者");
    const owner = filterProfile(draft, { kind: "owner" }, { sharedEvent: false });
    expect(owner.facts).toEqual(profile.facts);
  });

  it("同场成员通过活动入口能看到本场想找", () => {
    const v = filterProfile(profile, { kind: "event", eventId: EVENT }, { sharedEvent: true });
    expect(v.layout.blocks.map((b) => b.type)).toEqual(["cover", "seeking", "contact"]);
  });
});
