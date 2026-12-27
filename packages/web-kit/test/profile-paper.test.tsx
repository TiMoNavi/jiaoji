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

it("缺照片、缺简介仍有头像，精简版不出现空栏目或单格导航", () => {
  const html = render(profile(0));
  expect(html).toContain('data-brief="intro"');
  expect(html).toContain('src="/avatars/default-rect.png"');
  expect(html).not.toContain('id="about"');
  expect(html).not.toContain('id="contact"');
  expect(html).not.toContain('aria-label="快捷入口"');
  expect(html).not.toContain("paper-contents");
  expect(html).not.toContain("草稿");
});

it("休闲局只写兴趣也能看见姓名和兴趣，不捏造一句话定位", () => {
  const document = profile(4);
  document.layout.template = "card";
  const html = render(document);
  expect(html).toContain('data-template="manual"');
  expect(html).toContain(name);
  expect(html).toContain('data-brief="signature"');
  expect(html).not.toContain('aria-label="章节目录"');
  expect(html).toContain("在窗台画下午的影子。");
  expect(html).not.toContain('id="cover"');
  expect(html).not.toContain('href="#cover"');
});

it("私藏的经历和未确认的作品不挤占公开简介的版面", () => {
  const document = profile(0, 1, 2, 4);
  document.layout.blocks[1].hidden = true;
  document.facts[2].status = "draft";
  const html = render(document);
  expect(html).toContain('data-brief="intro"');
  expect(html).not.toContain("伙伴访谈");
  expect(html).not.toContain("在路口记下");
  document.facts[2].status = "confirmed";
  expect(render(document)).not.toContain("data-brief");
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
  expect(owner).toContain("/avatars/contact-hi.png");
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
