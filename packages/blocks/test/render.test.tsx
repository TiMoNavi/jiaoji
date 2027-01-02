import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SAMPLE_EVENT_ID, amberProfile, casualProfile, hackathonDevProfile } from "@jiaoji/mocks";
import { filterProfile } from "@jiaoji/policy";
import { ProfileData, type ProfileDataInput, type ViewerKind } from "@jiaoji/schema";
import { ProfilePage, buildPageModel, thinProfile } from "../src";
import { Markdown } from "../src/markdown";

const view = (input: ProfileDataInput, kind: ViewerKind) =>
  // 本场成员是“通过这场活动的入口、且同场”的访问者，必须带上 eventId
  filterProfile(
    ProfileData.parse(input),
    { kind, eventId: SAMPLE_EVENT_ID },
    { sharedEvent: true },
  );
const html = (input: ProfileDataInput, kind: ViewerKind, template?: "manual" | "card") =>
  renderToStaticMarkup(<ProfilePage profile={view(input, kind)} template={template} />);

describe("页面模型：按访问者裁剪后的栏目", () => {
  it("同一份数据，访客 / 本场成员 / 本人看到的栏目和事实不同", () => {
    const summary = (k: ViewerKind) =>
      buildPageModel(view(amberProfile, k)).sections.map((s) => `${s.node.type}:${s.facts.length}`);
    const anyone = summary("anyone");
    const event = summary("event");
    const owner = summary("owner");
    // 本场想找只给本场成员和本人看
    expect(anyone.some((x) => x.startsWith("seeking"))).toBe(false);
    expect(event.some((x) => x.startsWith("seeking"))).toBe(true);
    expect(owner.some((x) => x.startsWith("seeking"))).toBe(true);
    // 所在城市只给登录用户看：访客的 about 事实比登录用户少一条
    const aboutCount = (k: ViewerKind) =>
      buildPageModel(view(amberProfile, k)).sections.find((s) => s.node.type === "about")!.facts
        .length;
    expect(aboutCount("anyone")).toBe(aboutCount("member") - 1);
    expect(anyone).toMatchSnapshot("amber-anyone");
    expect(event).toMatchSnapshot("amber-event");
  });

  it("过滤后没有事实的积木整块隐藏，contact 保留", () => {
    const types = buildPageModel(view(thinProfile, "anyone")).sections.map((s) => s.node.type);
    expect(types).toEqual(["cover", "offers", "links", "contact"]);
  });

  it("按积木 schema 补默认值，缺字段的事实不让页面崩", () => {
    // 先通过校验，再把能给的 title 删掉（模拟旧版本留下的坏数据）：这条事实应被跳过而不是抛错
    const profile = view(thinProfile, "owner");
    profile.facts.find((f) => f.block === "offers")!.data = { backedBy: [] };
    expect(() => renderToStaticMarkup(<ProfilePage profile={profile} />)).not.toThrow();
    const types = buildPageModel(profile).sections.map((s) => s.node.type);
    expect(types).not.toContain("offers");
  });
});

describe("渲染输出", () => {
  it("manual：Amber 的主要栏目都出现，目录与栏目一一对应", () => {
    const out = html(amberProfile, "owner", "manual");
    for (const text of [
      "Hello,",
      "关于我",
      "Noumena",
      "核心资源",
      "合作案例",
      "PandaPal",
      "联系我",
      "生活与兴趣",
    ]) {
      expect(out).toContain(text);
    }
    const tocLinks = [...out.matchAll(/<a href="#([^"]+)"/g)]
      .map((m) => m[1])
      .filter((id) => id !== "main-content");
    for (const id of tocLinks) expect(out).toContain(`id="${id}"`);
    expect(tocLinks.length).toBeGreaterThan(8);
  });
});

describe("简卡、草稿、模板回退和联系渠道", () => {
  it("card：内容很少时不出现空模块，也不重复内容", () => {
    const out = html(thinProfile, "anyone", "card");
    expect(out).toContain("林芝（示例）");
    expect(out).toContain("想认识 TA");
    expect(out.match(/陪你试玩新桌游/g)).toHaveLength(1);
    expect(out).not.toContain("这次来");
  });

  it("草稿只在本人视图标出来", () => {
    const draft = structuredClone(thinProfile);
    draft.facts[1]!.status = "draft";
    expect(html(draft, "owner", "manual")).toContain("草稿");
    expect(html(draft, "anyone", "manual")).not.toContain("陪你试玩新桌游");
  });

  it("没有实现的模板（bento）回退到 manual，不让页面空掉", () => {
    const out = html(hackathonDevProfile, "owner");
    expect(out).toContain('data-template="manual"');
    expect(out).toContain("本场想找");
  });

  it("页面里不出现联系渠道：只有入口按钮（渠道由联系方式服务提供）", () => {
    for (const p of [amberProfile, casualProfile, hackathonDevProfile]) {
      const out = html(p, "owner");
      expect(out).not.toMatch(/mailto:|tel:|wxid_|\b1[3-9]\d{9}\b/);
    }
  });
});

describe("Markdown 子集", () => {
  const md = (s: string) => renderToStaticMarkup(<Markdown source={s} />);
  it("不渲染 HTML，也不放行 javascript: 链接", () => {
    const out = md(
      "<script>alert(1)</script> [点我](javascript:alert(1)) [好](https://example.com)",
    );
    expect(out).not.toContain("<script>");
    expect(out).toContain("&lt;script&gt;");
    expect(out).not.toContain('href="javascript:');
    expect(out).toContain('href="https://example.com"');
    expect(out).toContain('rel="noopener noreferrer nofollow"');
  });
  it("支持段落、列表、粗体、斜体", () => {
    expect(md("**重点**和*强调*")).toBe("<p><strong>重点</strong>和<em>强调</em></p>");
    expect(md("- 一\n- 二")).toBe("<ul><li>一</li><li>二</li></ul>");
  });
});
