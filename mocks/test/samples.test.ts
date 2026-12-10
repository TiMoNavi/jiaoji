import { filterProfile } from "@jiaoji/policy";
import { EventContext, ProfileData } from "@jiaoji/schema";
import { describe, expect, it } from "vitest";
import {
  SAMPLE_EVENT_ID,
  amberProfile,
  casualProfile,
  createEventReadStub,
  hackathonDevProfile,
  sampleHackathon,
} from "../src/index";

const samples = {
  amber: amberProfile,
  "hackathon-dev": hackathonDevProfile,
  casual: casualProfile,
};

describe.each(Object.entries(samples))("样例 %s", (_name, input) => {
  it("通过 profileData v2 校验", () => {
    const r = ProfileData.safeParse(input);
    if (!r.success) throw new Error(r.error.message);
  });

  it("每条事实都有来源，且不含联系方式", () => {
    const p = ProfileData.parse(input);
    const raw = JSON.stringify(p);
    expect(raw).not.toMatch(/mailto:|@[\w-]+\.(com|world|cn)\b/);
    expect(raw).not.toMatch(/1[3-9]\d{9}/);
    expect(raw).not.toMatch(/qr-(wechat|feishu|community)/);
    for (const f of p.facts) expect(f.source.kind).toBeTruthy();
  });

  it("访客视图仍是合法的 profileData，且不含本场内容", () => {
    const p = ProfileData.parse(input);
    const v = filterProfile(p, { kind: "anyone" }, { ownerAgeBand: "adult", sharedEvent: false });
    expect(ProfileData.safeParse(v).success).toBe(true);
    expect(v.facts.every((f) => f.eventId === null && f.audience === "public")).toBe(true);
  });
});

describe("Amber 样例", () => {
  const p = ProfileData.parse(amberProfile);
  it("覆盖了 Amber 模板的主要模块", () => {
    const types = new Set(p.layout.blocks.map((b) => b.type));
    for (const t of [
      "cover",
      "about",
      "links",
      "experience",
      "projects",
      "featured",
      "collaboration",
      "contact",
      "interests",
      "gallery",
    ]) {
      expect(types).toContain(t);
    }
  });
  it("同场成员通过活动入口能看到本场想找，访客看不到", () => {
    const ev = filterProfile(
      p,
      { kind: "event", eventId: SAMPLE_EVENT_ID },
      { ownerAgeBand: "adult", sharedEvent: true },
    );
    const anyone = filterProfile(
      p,
      { kind: "anyone" },
      { ownerAgeBand: "adult", sharedEvent: false },
    );
    expect(ev.layout.blocks.some((b) => b.type === "seeking")).toBe(true);
    expect(anyone.layout.blocks.some((b) => b.type === "seeking")).toBe(false);
    // 只给登录用户看的“坐标”
    expect(anyone.facts.some((f) => f.text.startsWith("坐标"))).toBe(false);
  });
});

describe("EventRead 桩", () => {
  it("固定返回示例黑客松，并通过 schema 校验", async () => {
    const stub = createEventReadStub();
    const ctx = await stub.context("0d6c1e7a-9f2b-4c3d-8e5f-6a7b8c9d0e1f");
    expect(EventContext.parse(ctx).profile.kind).toBe("hackathon");
    expect(ctx?.id).toBe("0d6c1e7a-9f2b-4c3d-8e5f-6a7b8c9d0e1f");
    expect(sampleHackathon.profile.lens.default_layout).toBe("bento");
    expect(await stub.lensOf(SAMPLE_EVENT_ID)).toBe("hackathon");
  });
});
