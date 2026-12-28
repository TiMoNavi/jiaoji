import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { amberProfile } from "@jiaoji/mocks";
import { ProfileData } from "@jiaoji/schema";
import {
  DEFAULT_ORDER,
  ProfilePage,
  SectionPreview,
  sampleProfile,
  toAmberData,
  buildPageModel,
  SAMPLE_CHANNELS,
} from "../src";
import { AMBER_ICONS } from "../src/amber/icons";

const render = (options?: Parameters<typeof ProfilePage>[0]["options"]) =>
  renderToStaticMarkup(<ProfilePage profile={ProfileData.parse(amberProfile)} options={options} />);

describe("默认头像", () => {
  const about = () =>
    ProfileData.parse(
      sampleProfile("关于", "about", undefined, [
        {
          block: "about",
          role: "identity",
          text: "bio",
          data: { kind: "bio", text: "做点小东西。" },
        },
      ]),
    );
  it("没有头像时“关于我”用长方形默认头像，图片地址可换，不绘制像素人", () => {
    const out = renderToStaticMarkup(<ProfilePage profile={about()} />);
    expect(out).toContain('data-shape="rect"');
    expect(out).toContain('src="/avatars/default-rect.png"');
    expect(out).not.toContain('data-placeholder="avatar"');
    const custom = renderToStaticMarkup(
      <ProfilePage profile={about()} options={{ avatarUrls: { rect: "/x/r.png" } }} />,
    );
    expect(custom).toContain('src="/x/r.png"');
  });
  it("只有关于我一个快捷入口时不重复输出占整行的栏目标题", () => {
    const profile = about();
    const page = toAmberData(profile, {
      owner: profile.owner,
      mediaUrl: (id) => id,
      ownerView: false,
      channels: [],
    });
    expect(page.opening?.shortcuts).toBeUndefined();
    const html = renderToStaticMarkup(<ProfilePage profile={profile} />);
    expect(html).not.toContain('aria-label="快捷入口"');
    expect(html).toContain('src="/avatars/default-rect.png"');
  });
  it("联系面板默认用方形卡通插画，不拿本人照片顶替", () => {
    const profile = ProfileData.parse(structuredClone(amberProfile));
    profile.owner.avatar = { src: "/me.jpg", alt: "我" };
    for (const b of profile.layout.blocks)
      if (b.type === "contact") delete (b.props as Record<string, unknown>).avatar;
    const out = renderToStaticMarkup(<ProfilePage profile={profile} />);
    expect(out).toContain("/avatars/default-square.png");
  });
});

describe("这次来（purpose，D22）", () => {
  it("渲染成“这次来”栏目：一句话加想聊的话题；想找什么样的人不在页面上", () => {
    const profile = ProfileData.parse(
      sampleProfile("", "purpose", undefined, [
        {
          block: "purpose",
          role: "now",
          text: "想找做硬件的人聊聊",
          data: {
            statement: "想把原型做成能卖的东西，来听听别人怎么落地",
            topics: ["硬件量产", "冷启动"],
          },
        },
      ]),
    );
    const out = renderToStaticMarkup(<ProfilePage profile={profile} />);
    expect(out).toContain('id="purpose"');
    expect(out).toContain("这次来");
    expect(out).toContain("想把原型做成能卖的东西");
    expect(out).toContain("硬件量产、冷启动");
  });
});

describe("Amber 渲染器（模板和原型的原样移植）", () => {
  it("顺序、标题、词块个数都可以通过 options 改，不用动渲染器", () => {
    const reorder = DEFAULT_ORDER.filter((m) => m !== "about");
    expect(render({ order: reorder })).not.toContain('id="about"');
    // 版式里没写标题的栏目，用 options 里的默认标题
    const about = ProfileData.parse(
      sampleProfile("", "about", undefined, [
        {
          block: "about",
          role: "identity",
          text: "bio",
          data: { kind: "bio", text: "做点小东西。" },
        },
      ]),
    );
    const out = renderToStaticMarkup(
      <ProfilePage profile={about} options={{ titles: { about: { title: "自我介绍" } } }} />,
    );
    expect(out).toContain("<span>自我介绍</span>");
  });

  it("目录里的每个锚点都有对应的栏目", () => {
    const out = render();
    const ids = [...out.matchAll(/<a href="#([^"]+)"/g)]
      .map((m) => m[1]!)
      .filter((id) => !["main-content", "cover"].includes(id));
    expect(ids.length).toBeGreaterThan(6);
    for (const id of ids) expect(out, id).toContain(`id="${id}"`);
  });

  it("样式表和模板、原型的来源文件一致：重新生成不会有差别", () => {
    // 生成脚本是唯一来源；这里只检查关键片段都在，避免有人直接改了生成物
    const css = readFileSync(new URL("../src/amber/amber.css", import.meta.url), "utf8");
    for (const piece of [
      ".amber .topbar",
      ".amber .cloud-block",
      ".word-cloud",
      ".hero-grid",
      ".qr-list",
      ".amber .block .heading",
    ]) {
      expect(css, piece).toContain(piece);
    }
    expect(css).not.toMatch(/(^|\n)\s*(body|html|main)\s*[{,]/);
  });

  it("图标取自模板的 23 个，每个都有内容", () => {
    expect(Object.keys(AMBER_ICONS)).toHaveLength(23);
    for (const icon of Object.values(AMBER_ICONS)) expect(icon.inner.length).toBeGreaterThan(10);
  });

  it("联系渠道只在渲染时传入；联系方式不进适配器数据以外的任何地方", () => {
    const profile = ProfileData.parse(amberProfile);
    const model = buildPageModel(profile);
    const ctx = {
      owner: profile.owner,
      mediaUrl: (id: string) => `/m/${id}`,
      ownerView: true,
      channels: SAMPLE_CHANNELS,
    };
    const withChannels = toAmberData(profile, ctx, {}, model);
    expect(withChannels.contact?.links.some((l) => l.href === "mailto:hello@example.com")).toBe(
      true,
    );
    const without = toAmberData(profile, { ...ctx, channels: [] }, {}, model);
    expect(JSON.stringify(without)).not.toContain("hello@example.com");
    expect(JSON.stringify(profile)).not.toContain("hello@example.com");
  });

  it("草稿：本人视图的栏目标题旁标出还有几条没确认；访客没有", () => {
    const profile = ProfileData.parse(structuredClone(amberProfile));
    const f = profile.facts.find((x) => x.block === "experience")!;
    f.status = "draft";
    const own = renderToStaticMarkup(<ProfilePage profile={profile} />);
    expect(own).toContain("草稿 · 1 条未确认");
    const visitor = renderToStaticMarkup(
      <ProfilePage profile={{ ...profile, meta: { ...profile.meta, view: "anyone" } }} />,
    );
    expect(visitor).not.toContain("草稿");
  });

  it("单块预览不带顶栏和目录，同一页放多份时各用自己的 id", () => {
    const profile = ProfileData.parse(
      sampleProfile("关于", "about", undefined, [
        {
          block: "about",
          role: "identity",
          text: "bio",
          data: { kind: "bio", text: "做点小东西。" },
        },
      ]),
    );
    const out = renderToStaticMarkup(
      <>
        <SectionPreview profile={profile} rootId="a" />
        <SectionPreview profile={profile} rootId="b" />
      </>,
    );
    expect(out).toContain('id="a"');
    expect(out).toContain('id="b"');
    expect(out).not.toContain('class="topbar"');
    expect(out).not.toContain('id="sidebar"');
  });
});

describe("论文、演讲、仓库等小模块", () => {
  const seeds = [
    {
      block: "education",
      role: "evidence",
      text: "某大学",
      data: {
        school: "某大学",
        major: "电子信息工程",
        degree: "本科",
        period: "2021 – 2025",
        start: "2021",
      },
    },
  ];
  it("教育经历省略学校时用专业作标题", () => {
    const profile = ProfileData.parse(
      sampleProfile("", "education", "timeline", [
        {
          block: "education",
          role: "evidence",
          text: "电子信息工程本科",
          data: { major: "电子信息工程", degree: "本科" },
        },
      ]),
    );
    const out = renderToStaticMarkup(<ProfilePage profile={profile} />);
    expect(out).toContain("<h3>电子信息工程</h3>");
    expect(out).toContain("本科");
    expect(out).not.toContain("undefined");
  });
  it("教育经历走时间线，学校是标题、专业·学位是副题", () => {
    const out = renderToStaticMarkup(
      <ProfilePage
        profile={ProfileData.parse(sampleProfile("", "education", "timeline", seeds))}
      />,
    );
    expect(out).toContain('id="education"');
    expect(out).toContain("<h3>某大学</h3>");
    expect(out).toContain("电子信息工程 · 本科");
    expect(out).toContain("教育经历");
  });
  it("论文和仓库的标题带链接，副题合并刊物·年份·作者位次", () => {
    const pub = renderToStaticMarkup(
      <ProfilePage
        profile={ProfileData.parse(
          sampleProfile("", "publications", "list", [
            {
              block: "publications",
              role: "evidence",
              text: "p",
              data: {
                title: "轻量检测",
                venue: "某会议",
                year: "2025",
                authorship: "第二作者",
                href: "https://example.com/p",
              },
            },
          ]),
        )}
      />,
    );
    expect(pub).toContain('href="https://example.com/p"');
    expect(pub).toContain("某会议 · 2025 · 第二作者");
    const repo = renderToStaticMarkup(
      <ProfilePage
        profile={ProfileData.parse(
          sampleProfile("", "repos", "list", [
            {
              block: "repos",
              role: "evidence",
              text: "r",
              data: {
                name: "tinydet",
                language: "C++",
                contribution: "量化",
                href: "https://example.com/r",
              },
            },
          ]),
        )}
      />,
    );
    expect(repo).toContain("我做的：量化");
  });
  it("奖项和证书用类别标出来；链接字段不接受 javascript:", () => {
    const out = renderToStaticMarkup(
      <ProfilePage
        profile={ProfileData.parse(
          sampleProfile("", "awards", "list", [
            {
              block: "awards",
              role: "evidence",
              text: "a",
              data: { title: "软件设计师", kind: "certificate", issuer: "某中心", date: "2023" },
            },
          ]),
        )}
      />,
    );
    expect(out).toContain("证书 · 某中心 · 2023");
    expect(
      ProfileData.safeParse(
        sampleProfile("", "talks", "list", [
          {
            block: "talks",
            role: "evidence",
            text: "t",
            data: { title: "x", href: "javascript:alert(1)" },
          },
        ]),
      ).success,
    ).toBe(false);
  });
});
