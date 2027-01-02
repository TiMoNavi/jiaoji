import { describe, expect, it } from "vitest";
import { SAMPLE_EVENT_ID, VersionConflictError, createMockStore } from "../src/index";

it("访客页已隐去的来源不能回写到本人草稿", () => {
  const store = createMockStore();
  const profile = store.get("hack-demo")!.profile;
  expect(profile.facts.length).toBeGreaterThan(0);
  const facts = profile.facts.map((fact) => ({ ...fact, source: { kind: "withheld" as const } }));
  expect(() => store.put("copy", { ...profile, facts })).toThrow();
  expect(store.get("copy")).toBeUndefined();
});

describe("DraftStore / profile.* 工具桩", () => {
  it("propose add：校验通过后写入草稿，seeking 自动带活动范围", () => {
    const store = createMockStore();
    const before = store.get("hack-demo")!.version;
    const { result, ops } = store.propose(
      "hack-demo",
      {
        ops: [
          {
            op: "add",
            origin: "said",
            block: "seeking",
            text: "找一位做过工业设计的队友",
            value: { title: "找一位做过工业设计的队友" },
            src: { kind: "interview", turn: 7 },
          },
        ],
      },
      { eventId: SAMPLE_EVENT_ID },
    );
    expect(result.rejected).toEqual([]);
    expect(result.draft_version).toBe(before + 1);
    const fact = store
      .get("hack-demo")!
      .profile.facts.find((f) => f.id === result.applied[0]!.fact_id)!;
    expect(fact.eventId).toBe(SAMPLE_EVENT_ID);
    expect(fact.audience).toBe("event");
    expect(fact.status).toBe("draft");
    expect(ops.map((o) => o.op)).toEqual(["fact.upsert", "block.upsert"]);
  });

  it("propose：不符合积木 schema 的写入被拒绝，其余照常应用", () => {
    const store = createMockStore();
    const { result } = store.propose("amber", {
      ops: [
        {
          op: "add",
          origin: "said",
          block: "offers",
          text: "x",
          value: { nope: 1 },
          src: { kind: "user_edit" },
        },
        {
          op: "add",
          origin: "said",
          block: "interests",
          text: "攀岩",
          value: { title: "攀岩" },
          src: { kind: "interview", turn: 2 },
        },
      ],
    });
    expect(result.rejected.map((r) => r.index)).toEqual([0]);
    expect(result.applied.map((a) => a.index)).toEqual([1]);
  });

  it("AI 不能放宽受众", () => {
    const store = createMockStore();
    const { result } = store.propose("amber", {
      ops: [
        {
          op: "add",
          origin: "said",
          block: "interests",
          text: "x",
          value: { title: "冥想" },
          audience: "owner",
          src: { kind: "interview", turn: 3 },
        },
      ],
    });
    const f = store.get("amber")!.profile.facts.find((x) => x.id === result.applied[0]!.fact_id)!;
    expect(f.audience).toBe("owner");
  });

  it("propose set：按 JSON Pointer 修改字段", () => {
    const store = createMockStore();
    const target = store.get("casual-demo")!.profile.facts.find((f) => f.block === "interests")!;
    const { result } = store.propose("casual-demo", {
      ops: [
        {
          op: "set",
          fact: target.id,
          path: "/note",
          value: "每周六下午三点",
          src: { kind: "user_edit" },
        },
      ],
    });
    expect(result.rejected).toEqual([]);
    const f = store.get("casual-demo")!.profile.facts.find((x) => x.id === target.id)!;
    expect(f.data.note).toBe("每周六下午三点");
    expect(f.rev).toBe(target.rev + 1);
  });

  it("用户编辑要求 base_version 最新，否则冲突；get_draft 会带出用户的修改", () => {
    const store = createMockStore();
    const rec = store.get("amber")!;
    const v = rec.version;
    store.patch("amber", v, [{ op: "layout.set", template: "card" }]);
    expect(() => store.patch("amber", v, [{ op: "layout.set", template: "bento" }])).toThrow(
      VersionConflictError,
    );
    const digest = store.digest("amber");
    expect(digest.template).toBe("card");
    expect(digest.user_changes.length).toBe(1);
    expect(store.digest("amber").user_changes).toEqual([]);
  });
});
