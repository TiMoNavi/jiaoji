import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { filterProfile } from "@jiaoji/policy";
import { ProfileData } from "@jiaoji/schema";
import { ProfilePage, buildPageModel, labDraftToProfile } from "../src";
import { labState } from "./fixtures/lab-state";

describe("实验台草稿 → ProfileData", () => {
  const out = labDraftToProfile(labState, { lens: "hackathon" });

  it("产出合法的 ProfileData，名字取自“怎么叫我”", () => {
    expect(ProfileData.safeParse(out.profile).success).toBe(true);
    expect(out.profile.owner.displayName).toBe("周远");
  });

  it("不合格的事实进 skipped，带原因，不让转换失败", () => {
    const byId = Object.fromEntries(out.skipped.map((s) => [s.id, s.reason]));
    expect(byId["f_AaaaCCCC"]).toContain("start");
    expect(byId["f_AaaaDDDD"]).toContain("封面只能有一条");
    expect(byId["f_AaaaEEEE"]).toContain("unknown_block");
    expect(out.skipped).toHaveLength(3);
  });

  it("版式按固定顺序生成，purpose 暂用 seeking 承载并命名为“这次来”", () => {
    const sections = buildPageModel(out.profile).sections;
    expect(sections.map((s) => s.node.type)).toEqual([
      "cover",
      "about",
      "experience",
      "offers",
      "seeking",
      "interests",
      "links",
      "contact",
    ]);
    expect(sections.find((s) => s.node.type === "seeking")?.title).toBe("这次来");
  });

  it("统计每种积木收到和渲染的条数", () => {
    expect(out.counts["experience"]).toEqual({ received: 2, used: 1 });
    expect(out.counts["cover"]).toEqual({ received: 2, used: 1 });
  });
});

describe("实验台草稿的可见范围", () => {
  it("本人视图能渲染，未确认的标成草稿；访客视图看不到草稿", () => {
    const out = labDraftToProfile(labState, { lens: "hackathon" });
    const own = renderToStaticMarkup(<ProfilePage profile={out.profile} />);
    expect(own).toContain("硕士研究生");
    expect(own).toContain("骑行");
    expect(own).toContain("草稿");
    const visitor = filterProfile(out.profile, { kind: "anyone" }, { sharedEvent: false });
    const pub = renderToStaticMarkup(<ProfilePage profile={visitor} />);
    expect(pub).not.toContain("骑行");
    expect(pub).toContain("硕士研究生");
  });

  it("没有任何事实时也能渲染（访谈刚开始）", () => {
    const empty = labDraftToProfile({ facts: [] });
    expect(() => renderToStaticMarkup(<ProfilePage profile={empty.profile} />)).not.toThrow();
  });
});

describe("旧版实验台的事实 ID", () => {
  it("不合 schema 的 ID（含 o）被换成合法 ID，引用跟着换，页面照常渲染", () => {
    const legacy = structuredClone(labState);
    const exp = legacy.facts.find((f) => f.id === "f_Aaaa6666")!;
    exp.id = "f_7GDg2eoC";
    legacy.facts.find((f) => f.block === "offers")!.value.backedBy = ["f_7GDg2eoC"];
    const out = labDraftToProfile(legacy, { lens: "hackathon" });
    const ids = out.profile.facts.map((f) => f.id);
    expect(ids).not.toContain("f_7GDg2eoC");
    const offer = out.profile.facts.find((f) => f.block === "offers")!;
    const backed = (offer.data as { backedBy: string[] }).backedBy[0];
    expect(ids).toContain(backed);
    expect(renderToStaticMarkup(<ProfilePage profile={out.profile} />)).toContain(
      "依据：硕士研究生",
    );
  });
});
