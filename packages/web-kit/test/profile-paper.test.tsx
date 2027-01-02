import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ProfileData } from "@jiaoji/schema";
import { ProfilePaper, PublishedPaper } from "../src/profile/profile-paper";

const name = "把街角的老建筑画下来的人";
const seeds = [
  ["cover", "identity", { headline: "我给步行的人画小地图。" }],
  ["about", "identity", { kind: "bio", text: "在路口记下人们问路的方式。" }],
  [
    "projects",
    "evidence",
    {
      title: "弄堂问路卡",
      contribution: "member",
      stage: "prototype",
      description: "伙伴访谈，我画地图。",
    },
  ],
  ["collaboration", "offer", { title: "试着走一段", description: "我们一起记录容易走错的地方。" }],
  ["interests", "interest", { title: "铅笔画", description: "在窗台画下午的影子。" }],
] as const;

function profile(...indices: number[]) {
  const facts = indices.map((index) => {
    const [block, role, data] = seeds[index];
    return {
      id: "f_ABCDEFG" + (index + 2),
      block,
      role,
      data,
      text: block,
      source: { kind: "withheld" },
      status: "confirmed",
      audience: "public",
    };
  });
  const blocks = facts.map(({ block, id }, index) => ({
    id: "b_ABCDE" + (index + 2),
    type: block,
    factIds: [id],
  }));
  return ProfileData.parse({
    schemaVersion: 2,
    owner: { displayName: name, handle: "pencil" },
    layout: { template: "manual", blocks },
    meta: { view: "anyone", publishedNo: 2 },
    facts,
  });
}

const render = (value: ProfileData) => renderToStaticMarkup(<ProfilePaper profile={value} />);

it("文字、目录和快捷入口都只引用可见的栏目", () => {
  const document = profile(0, 1, 2, 3, 4);
  document.layout.blocks[4].hidden = true;
  const html = render(document);
  expect(html).toContain(name);
  expect(html).not.toContain("data-brief");
  expect(html).toContain("伙伴访谈，我画地图。");
  expect(html).toContain("参与 · 原型");
  expect(html).toContain("试着走一段");
  expect(html).not.toContain("铅笔画");
  expect(html).not.toContain("#life");
  expect(html).toContain('aria-label="快捷入口"');
  expect(html).toContain('class="paper-contents"');
  expect(html.match(/href="#products"/g)).toHaveLength(3);
  for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) expect(html).toContain(`id="${id}"`);
});

it("缺照片、缺简介时仍按相同的关于我左右排版，不出现空栏目或单格导航", () => {
  const html = render(profile(0));
  expect(html).not.toContain("data-brief");
  expect(html).toContain('src="/avatars/default-rect.png"');
  expect(html).toContain('id="about"');
  expect(html).toContain('class="bio-layout has-portrait"');
  expect(html).toContain("<dt>叫我</dt><dd>" + name + "</dd>");
  expect(html).not.toContain('id="contact"');
  expect(html).not.toContain('aria-label="快捷入口"');
  expect(html).not.toContain("paper-zoom");
  expect(html).not.toContain("草稿");
});

it("休闲局只写兴趣也能看见姓名和兴趣，不捏造一句话定位", () => {
  const document = profile(4);
  document.layout.template = "card";
  const html = render(document);
  expect(html).toContain('data-template="manual"');
  expect(html).toContain(name);
  expect(html).not.toContain("data-brief");
  expect(html).toContain('class="bio-layout has-portrait"');
  expect(html).toContain('src="/avatars/default-rect.png"');
  expect(html).toContain("在窗台画下午的影子。");
  expect(html).not.toContain('id="cover"');
  expect(html).not.toContain('href="#cover"');
});

it("私藏的经历和未确认的作品不挤占公开简介的版面", () => {
  const document = profile(0, 1, 2, 4);
  document.layout.blocks[1].hidden = true;
  document.facts[2].status = "draft";
  const html = render(document);
  expect(html).not.toContain("data-brief");
  expect(html).toContain('class="bio-layout has-portrait"');
  expect(html).not.toContain("伙伴访谈");
  expect(html).not.toContain("在路口记下");
  document.facts[2].status = "confirmed";
  expect(render(document)).toContain("伙伴访谈");
});

it("同一份草稿的栏目只有本人能预览，联系插画也不跟着头像变", () => {
  const document = profile(0, 1, 2, 3);
  document.facts[2].status = "draft";
  document.owner.avatar = { src: "/avatars/example.png", alt: "自选插图" };
  document.layout.blocks.push({
    id: "b_MAPRET",
    type: "contact",
    props: {},
    factIds: [],
    hidden: false,
    userLocked: false,
  });
  const visitor = render(document);
  expect(visitor).toContain('src="/avatars/example.png"');
  expect(visitor).not.toContain("弄堂问路卡");
  expect(visitor).not.toContain("联系我");
  expect(visitor).not.toContain("快捷入口");
  document.meta.view = "owner";
  const owner = render(document);
  expect(owner).toContain("弄堂问路卡");
  expect(owner).toContain("草稿 · 1 条未确认");
  expect(owner).toContain("/avatars/default-square.png");
  expect(owner).toContain("设置谁能看到你的联系信息");
  expect(owner).not.toContain("还没有设置联系方式");
});

it("未获授权和临时错误不显示上一份资料，错误可以重试", () => {
  for (const page of [
    { status: "missing" },
    { status: "loading" },
    { status: "error", message: "连接失败" },
  ] as const) {
    const html = renderToStaticMarkup(<PublishedPaper source={{ page, retry: () => {} }} />);
    expect(html).toContain('role="status"');
    expect(html).not.toContain("profile-document");
    expect(html.includes("重试")).toBe(page.status === "error");
  }
});

const eventId = "63ceedb8-8f2b-4d6f-a65a-36aa69999391";
const eventNeeds = ["找一起画标记的人", "", "找一起画标记的人"];
const channels = [{ id: "ch", label: "好友专用", kind: "other" as const, value: "授权口令" }];

it("同场正文按核对结果增加需要和好友渠道，版式没有联系栏也能看", () => {
  const page = profile(0, 1, 2, 3);
  page.meta.view = "event";
  const html = renderToStaticMarkup(
    <PublishedPaper
      source={{ page: { status: "ready", profile: page }, retry() {} }}
      eventId={eventId}
      eventNeeds={eventNeeds}
      channels={channels}
    />,
  );
  expect(html).not.toMatch(/paper-contents|topbar|paper-zoom|sidebar|data-brief/);
  expect(html).toContain('class="amber-main"');
  expect(html).toContain('id="event-needs"');
  expect(html).toContain("这场想找");
  expect(html).toContain("找一起画标记的人");
  expect(html).toContain('id="contact"');
  expect(html).toContain("好友专用：授权口令");
  expect(html).not.toContain("设置谁能看到你的联系信息");
  expect(page.layout.blocks.some((b) => b.type === "contact")).toBe(false);
  const plain = renderToStaticMarkup(<ProfilePaper profile={page} eventId={eventId} />);
  expect(plain).not.toMatch(/id="event-needs"|id="contact"|授权口令|这场想找/);
});

it("匿名页或已切换场次时，即使传入旧详情也不展示需要和渠道", () => {
  const page = profile(0, 1, 2);
  const show = () =>
    renderToStaticMarkup(
      <ProfilePaper profile={page} eventId={eventId} eventNeeds={eventNeeds} channels={channels} />,
    );
  expect(show()).not.toMatch(/这场想找|授权口令|好友专用/);
  page.meta.view = "event";
  page.scope = "event:2a699813-6f4a-4adf-9a64-e85b606786e2";
  expect(show()).not.toMatch(/这场想找|授权口令|好友专用/);
});

it("受限视角错误时不展示渠道、旧需要和上一版名称", () => {
  const html = renderToStaticMarkup(
    <PublishedPaper
      source={{ page: { status: "error", message: "请重新核对权限" }, retry() {} }}
      eventId={eventId}
      eventNeeds={eventNeeds}
      channels={channels}
    />,
  );
  expect(html).toContain("请重新核对权限");
  expect(html).not.toMatch(/这场想找|授权口令|好友专用/);
  expect(html).not.toContain(name);
});

it("旧快填项目和栏目只显示原文，保留真实的参与程度和阶段", () => {
  const page = profile(0, 1, 2);
  page.layout.blocks[2].title = "我能负责的部分";
  page.facts[2].data.title = "我负责的部分";
  const html = render(page);
  expect(html).not.toMatch(/我能负责的部分|我负责的部分|我做过的事/);
  expect(html).toContain("参与 · 原型");
  expect(html).toContain("伙伴访谈，我画地图。");
  expect(html).not.toContain("product-description");
  page.facts[2].text = "我负责的部分";
  delete page.facts[2].data.description;
  expect(render(page)).not.toContain('id="products"');
});
