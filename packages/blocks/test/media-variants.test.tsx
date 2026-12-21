import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ProfileData } from "@jiaoji/schema";
import {
  MEDIA_SAMPLES,
  ProfilePage,
  SAMPLE_CHANNELS,
  buildPageModel,
  sampleProfile,
} from "../src";
import { DefaultAvatar } from "../src/avatar-art";

const render = (key: string) =>
  renderToStaticMarkup(<ProfilePage profile={ProfileData.parse(MEDIA_SAMPLES[key]!.data)} />);
const sectionMedia = (key: string, type: string) =>
  buildPageModel(ProfileData.parse(MEDIA_SAMPLES[key]!.data)).sections.find(
    (s) => s.node.type === type,
  )!.media;

describe("照片情况：同一个积木按照片多 / 少 / 无自动换版式", () => {
  it("照片情况的判定", () => {
    expect(sectionMedia("interests-rich", "interests")).toEqual({
      photos: 4,
      total: 4,
      mode: "rich",
    });
    expect(sectionMedia("interests-some", "interests")).toEqual({
      photos: 1,
      total: 4,
      mode: "some",
    });
    expect(sectionMedia("interests-none", "interests")).toEqual({
      photos: 0,
      total: 4,
      mode: "none",
    });
  });

  it("兴趣：照片进“生活与兴趣”的照片墙，没有照片就不画图（不放占位图冒充）", () => {
    const rich = render("interests-rich");
    expect(rich).toContain('class="life-gallery"');
    expect(rich.match(/<figure/g)).toHaveLength(4);
    const some = render("interests-some");
    expect(some.match(/<figure/g)).toHaveLength(1);
    const none = render("interests-none");
    expect(none).not.toContain("<img");
    expect(none).not.toContain("life-gallery");
    expect(none).toContain("interest-list");
  });

  it("照片墙：每张照片一格，照片的说明跟着照片", () => {
    for (const [key, n] of [
      ["gallery-1", 1],
      ["gallery-2", 2],
      ["gallery-3", 3],
      ["gallery-6", 6],
    ] as const) {
      expect(render(key).match(/<figure/g), key).toHaveLength(n);
    }
  });

  it("作品：没照片的不画图，有照片的用照片", () => {
    expect(render("projects-none")).not.toContain("<img");
    expect(render("projects-rich")).toContain("<img");
    expect(render("projects-rich")).toContain('id="products"');
  });

  it("作品版式写 case 走“合作案例”，其余走“作品与产品”", () => {
    const profile = ProfileData.parse(structuredClone(MEDIA_SAMPLES["projects-rich"]!.data));
    profile.layout.blocks.find((b) => b.type === "projects")!.variant = "case";
    const out = renderToStaticMarkup(<ProfilePage profile={profile} />);
    expect(out).toContain('id="cases"');
    expect(out).not.toContain('id="products"');
  });

  it("没有头像时用圆形卡通默认头像，有头像时优先用本人照片", () => {
    // 有“关于我”的画像里，头像位置不空着，版式不变
    const about = ProfileData.parse(
      sampleProfile("关于我", "about", undefined, [
        {
          block: "about",
          role: "identity",
          text: "bio",
          data: { kind: "bio", text: "做点小东西。" },
        },
      ]),
    );
    const html = renderToStaticMarkup(<ProfilePage profile={about} />);
    expect(html).toContain('data-placeholder="avatar"');
    expect(html).toContain('data-shape="rect"');
    expect(html).toContain('src="/avatars/default-rect.png"');
    const withAvatar = ProfileData.parse(structuredClone(about));
    withAvatar.owner.avatar = { src: "/mock-media/sample/cover.jpg", alt: "头像" };
    const out = renderToStaticMarkup(<ProfilePage profile={withAvatar} />);
    expect(out).not.toContain('data-placeholder="avatar"');
    expect(out).toContain("/mock-media/sample/cover.jpg");
  });

  it("圆形头像默认组件使用圆形卡通素材", () => {
    const out = renderToStaticMarkup(<DefaultAvatar shape="circle" />);
    expect(out).toContain('src="/avatars/default-circle.png"');
  });

  it("嵌入模式没有顶栏和目录栏（给积木总览和画布用）", () => {
    const profile = ProfileData.parse(MEDIA_SAMPLES["interests-rich"]!.data);
    const out = renderToStaticMarkup(<ProfilePage profile={profile} mode="embedded" />);
    expect(out).toContain('data-mode="embedded"');
    const page = renderToStaticMarkup(<ProfilePage profile={profile} />);
    expect(page).toContain('id="sidebar"');
    expect(page).toContain('class="topbar"');
  });

  it("渲染结果里没有旧版的 jp- 类名", () => {
    for (const key of Object.keys(MEDIA_SAMPLES)) {
      expect(render(key)).not.toMatch(/class="[^"]*\bjp-/);
    }
  });
});

describe("联系面板：渠道由外部传入，不在画像数据里", () => {
  const profile = ProfileData.parse(MEDIA_SAMPLES["interests-rich"]!.data);
  const withContact = {
    ...profile,
    layout: {
      ...profile.layout,
      blocks: [
        ...profile.layout.blocks,
        { id: "b_Cont2A", type: "contact", factIds: [], props: { topics: ["合作"] } },
      ],
    },
  } as unknown as typeof profile;

  it("没有渠道时只有一句话，不出现二维码和链接", () => {
    const out = renderToStaticMarkup(<ProfilePage profile={withContact} />);
    expect(out).toContain("想认识我？");
    expect(out).not.toContain("qr-list");
    expect(out).not.toContain("contact-links");
  });

  it("有渠道时：带图的二维码出二维码行，其余出链接行；没有图也没有链接的渠道只显示名字和备注", () => {
    const out = renderToStaticMarkup(
      <ProfilePage
        profile={withContact}
        channels={[
          ...SAMPLE_CHANNELS,
          {
            id: "ch-qr",
            kind: "wechat",
            label: "微信群",
            qr: { src: "/qr/demo-1.png", alt: "群二维码" },
          },
        ]}
      />,
    );
    expect(out).toContain("qr-list");
    expect(out).toContain("/qr/demo-1.png");
    expect(out).toContain('href="https://example.com/site"');
    expect(out).toContain('href="mailto:hello@example.com"');
    expect(out).toContain("微信（备注“来自交集”）");
    expect(out).not.toContain("想认识我？");
  });

  it("画像数据里的任何字段都不会带出渠道（渠道只来自 channels 参数）", () => {
    const out = renderToStaticMarkup(<ProfilePage profile={withContact} />);
    expect(out).not.toContain("hello@example.com");
  });
});

describe("栏目标题", () => {
  it("标题前有图标（取自模板）", () => {
    const out = renderToStaticMarkup(
      <ProfilePage profile={ProfileData.parse(MEDIA_SAMPLES["projects-one"]!.data)} />,
    );
    expect(out).toMatch(/<h2 class="heading-with-icon"[^>]*><svg/);
  });
});

describe("P2 积木渲染", () => {
  const base = ProfileData.parse(MEDIA_SAMPLES["interests-rich"]!.data);
  const withBlock = (type: string, facts: Record<string, unknown>[], variant?: string) => {
    const ids = facts.map((_, i) => `f_P2Fact${i + 2}`);
    return {
      ...base,
      layout: {
        ...base.layout,
        blocks: [{ id: "b_P2Blk2", type, factIds: ids, ...(variant ? { variant } : {}) }],
      },
      facts: facts.map((data, i) => ({
        id: ids[i]!,
        role: "evidence",
        block: type,
        text: "x",
        data,
        source: { kind: "interview" },
        status: "confirmed",
      })),
    } as unknown as typeof base;
  };
  it("数据卡每个数字都带口径", () => {
    const out = renderToStaticMarkup(
      <ProfilePage
        profile={withBlock("stats", [{ value: "40k+", label: "用户", basis: "18 个月累计" }])}
      />,
    );
    expect(out).toContain("stat-basis");
    expect(out).toContain("18 个月累计");
  });
  it("可以问我、技能与工具、引言能渲染", () => {
    expect(
      renderToStaticMarkup(
        <ProfilePage profile={withBlock("ask_me", [{ question: "怎么量化？" }])} />,
      ),
    ).toContain("怎么量化？");
    expect(
      renderToStaticMarkup(
        <ProfilePage
          profile={withBlock("stack", [{ group: "语言", items: [{ name: "C", level: "strong" }] }])}
        />,
      ),
    ).toContain("C（擅长）");
    const q = renderToStaticMarkup(
      <ProfilePage profile={withBlock("quote", [{ text: "先跑起来。" }], "pull")} />,
    );
    expect(q).toContain('<blockquote class="quote">');
    expect(q).toContain("先跑起来。");
  });
});
