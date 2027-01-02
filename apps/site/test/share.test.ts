import { afterEach, expect, it, vi } from "vitest";
import { ProfileData } from "@jiaoji/schema";
import { publicationFor, confirmPublication } from "@jiaoji/feature-profile/publication";
import { previewMetadata, loadPreview, publicOrigin } from "../lib/profile-preview";

const photoId = "8a4af847-288f-421f-bea8-4caa4e3ce84c";
const media = "/api/profiles/bridge/media/" + photoId;
const original = "2031-06-09T09:00:00.000Z";
const name = "桥面绘图员";
const intro = "把纸桥搭建过程画成图";
const fallback = "/avatars/default-circle.png";
const site = "https://example.invalid";
it("公开预览不传来源或归档，站点地址不可用时只返回通用提示", () => {
  const release = publicationFor(sample());
  for (const invalid of [undefined, "broken", "file:///private", "https://demo@other.invalid"]) {
    const head = previewMetadata(release, invalid);
    expect(head).toEqual(previewMetadata(null, site));
    expect(head.openGraph).toBeUndefined();
    expect(head.twitter).toBeUndefined();
  }
  const head = previewMetadata(release, site);
  expect(head.referrer).toBe("no-referrer");
  expect(head.robots).toMatchObject({ index: false, follow: false, noarchive: true });
  expect(head.openGraph).toMatchObject({ url: site + "/p/bridge" });
});
it("对外分享优先使用站点配置，否则使用前置应用转发的公开地址，不能把图片指向内部端口", () => {
  const request = new Headers({
    host: "127.0.0.1:3101",
    "x-forwarded-host": "share.example.invalid:3000",
    "x-forwarded-proto": "https",
  });
  expect(publicOrigin(request, "https://official.example.invalid/")).toBe(
    "https://official.example.invalid",
  );
  expect(publicOrigin(request)).toBe("https://share.example.invalid:3000");
  request.delete("x-forwarded-host");
  expect(publicOrigin(request)).toBe("https://127.0.0.1:3101");
  request.set("x-forwarded-host", "bad@outside.invalid");
  expect(publicOrigin(request)).toBe("https://127.0.0.1:3101");
});

it("仅作为头像的独立照片不能被复用为公开作品图", () => {
  const page = sample();
  page.facts = [
    {
      ...page.facts[0],
      role: "none",
      block: "gallery",
      data: { image: { src: media, mediaId: photoId } },
    },
  ];
  page.layout.blocks = [{ ...page.layout.blocks[0], type: "gallery" }];
  page.owner.avatar = undefined;
  const card = publicationFor(page);
  expect(card?.profile.facts).toEqual([]);
  expect(JSON.stringify(card)).not.toContain(media);
});

function entry(block: string, data: Record<string, unknown>, key: number) {
  const id = "f_aBcDeFG" + (key + 1);
  return {
    id,
    role: "identity",
    block,
    status: "confirmed",
    source: { kind: "withheld" },
    text: "展示",
    data,
  };
}
function sample() {
  const facts = [
    entry("cover", { headline: intro }, 1),
    entry("about", { kind: "tags", tags: ["设计", "纸桥"] }, 2),
    entry("offers", { title: "画分解图" }, 3),
    entry(
      "projects",
      {
        title: "折纸桥",
        contribution: "member",
        note: "结构设计",
        image: { src: media, mediaId: photoId },
      },
      4,
    ),
    entry("offers", { title: "记录承重实验" }, 5),
  ];
  return ProfileData.parse({
    schemaVersion: 2,
    owner: { handle: "bridge", displayName: name, avatar: { mediaId: photoId, src: media } },
    layout: {
      template: "manual",
      blocks: [
        { id: "b_ABCDE7", type: "cover", factIds: [facts[0].id] },
        { id: "b_ABCDE2", type: "projects", factIds: [facts[3].id] },
        { id: "b_ABCDE3", type: "about", factIds: [facts[1].id] },
        { id: "b_ABCDE4", type: "offers", factIds: [facts[4].id, facts[2].id] },
      ],
    },
    facts,
    meta: { publishedNo: 3, view: "anyone", updatedAt: original },
  });
}

afterEach(() => vi.unstubAllGlobals());
it("按发布布局顺序选公开文字、项目和同一人的独立头像，首个响应与导出共用", () => {
  const card = publicationFor(sample());
  expect(card?.profile.facts.map((f) => f.block)).toEqual([
    "cover",
    "projects",
    "about",
    "offers",
    "offers",
  ]);
  expect(card?.data).toMatchObject({
    name,
    role: intro,
    avatar: media,
    tags: ["设计", "纸桥"],
    offers: ["记录承重实验", "画分解图"],
  });
  expect(card?.profile.facts[1].data).toMatchObject({ note: "结构设计", image: { src: media } });
  const head = previewMetadata(card, site);
  expect(head.openGraph).toMatchObject({
    title: name,
    description: intro,
    images: [{ url: site + media }],
  });
  expect(head.description).toBe(intro);
  expect(head.twitter).toMatchObject({ title: name, description: intro, images: [site + media] });
});

it.each([
  undefined,
  "/api/me/profile/media/" + photoId,
  "/api/profiles/other/media/" + photoId,
  media + "?event_id=" + photoId,
  "/api/avatars/bridge?v=abc",
  "https://outside.invalid/a.png",
])("无照片、本人专用、跨人跨场或非法图用已有默认图 %s", (src) => {
  const page = sample();
  page.owner.avatar = src ? { src, alt: "旧图", mediaId: photoId } : undefined;
  const card = publicationFor(page);
  expect(card?.data.avatar).toBe(fallback);
  expect(card?.profile.owner.avatar).toBeUndefined();
  expect(previewMetadata(card, site).openGraph).toMatchObject({
    images: [{ url: site + fallback }],
  });
});

it("长名字不截尾，精简资料无虚构经历或活动，保留版本化账号头像", () => {
  const page = sample();
  page.owner.displayName = "在河边研究纸桥结构与光影的绘图工作室";
  page.owner.avatar = { alt: "本人", src: "/api/avatars/bridge?v=1912324567890" };
  page.facts = page.facts.slice(0, 1);
  page.layout.blocks = page.layout.blocks.slice(0, 1);
  const card = publicationFor(page);
  expect(card?.data.name).toBe(page.owner.displayName);
  expect(card?.data.avatar).toBe(page.owner.avatar.src);
  expect(card?.profile.layout.blocks).toHaveLength(1);
  expect(JSON.stringify(card)).not.toMatch(/黑客松|现场|承重|折纸桥/);
});

it("只剩可见兴趣时预览取现有标题，不用他场需要", () => {
  const page = sample();
  page.layout.blocks = [{ ...page.layout.blocks[0], type: "interests" }];
  page.facts = [
    { ...page.facts[0], role: "interest", block: "interests", data: { title: "河岸采风" } },
  ];
  expect(previewMetadata(publicationFor(page), site).description).toBe("河岸采风");
});

it("页面源数据、摘要和导出排除草稿、联系方式、需要、未确认、隐藏、未挂栏目与私有来源", () => {
  const page = sample();
  const secret = "不进图片";
  page.facts[0].data.contacts = secret;
  page.facts[0].source = { kind: "link", url: secret };
  page.facts[1].status = "draft";
  page.facts[2].role = "seek";
  page.facts[3].data.image = { src: "/api/me/" + secret };
  page.facts[4].data.title = "demo@invalid.test";
  page.layout.blocks.push({
    ...page.layout.blocks[0],
    id: "b_ABCDE5",
    type: "contact",
    title: secret,
    factIds: [],
  });
  page.layout.blocks.push({
    ...page.layout.blocks[0],
    id: "b_ABCDE6",
    hidden: true,
    title: secret,
    factIds: [],
  });
  const card = publicationFor(page);
  expect(card?.data.role).toBe(intro);
  expect(JSON.stringify(card)).not.toMatch(
    /不进图片|@invalid|画分解图|承重实验|联系|me\/|["]设计["]/,
  );
  expect(card?.profile.facts.every((f) => f.source.kind === "withheld")).toBe(true);
  for (const change of [
    { audience: "owner" as const },
    { status: "withdrawn" as const },
    { eventId: photoId },
  ]) {
    const subject = sample();
    Object.assign(subject.facts[0], change);
    expect(JSON.stringify(publicationFor(subject))).not.toContain(intro);
  }
});
it("错误受众、旧记录缺版本、外场页面和本人草稿都不可导出", () => {
  const page = sample();
  for (const change of [
    { scope: "event:" + photoId },
    { meta: { ...page.meta, view: "owner" } },
    { meta: { view: "anyone" } },
    { meta: { ...page.meta, publishedNo: undefined } },
  ]) {
    expect(publicationFor({ ...page, ...change })).toBeNull();
  }
  expect(JSON.stringify(previewMetadata(null, site))).not.toMatch(/bridge|images|纸桥/);
});
function reply(profile: unknown) {
  return Response.json({ profile, viewer: "anyone" });
}

it("只读无登录版，发布更新后重读换名，非公开、注销、撤回和错账号不留旧内容", async () => {
  const page = sample();
  const renamed = {
    ...page,
    owner: { ...page.owner, displayName: "纸桥实验站" },
    meta: { ...page.meta, publishedNo: 4 },
  };
  const request = vi
    .fn()
    .mockResolvedValueOnce(reply(page))
    .mockResolvedValueOnce(reply(renamed))
    .mockResolvedValueOnce(reply({ ...page, owner: { ...page.owner, handle: "other" } }));
  vi.stubGlobal("fetch", request);
  expect((await loadPreview("bridge"))?.data.name).toBe(name);
  expect((await loadPreview("bridge"))?.data.name).toBe("纸桥实验站");
  expect(await loadPreview("bridge")).toBeNull();
  for (const status of [401, 403, 404, 503]) {
    request.mockResolvedValueOnce(new Response("不进预览", { status }));
    expect(await loadPreview("bridge")).toBeNull();
  }
  expect(await loadPreview("me")).toBeNull();
  expect(request).toHaveBeenCalledTimes(7);
});
it("保存前重读，版本、权限、姓名或正文变更时不能沿用旧卡，只有同版本本人通过", async () => {
  const page = sample();
  const card = publicationFor(page)!;
  const request = vi.fn().mockResolvedValueOnce(reply(page));
  vi.stubGlobal("fetch", request);
  expect(await confirmPublication(card)).toEqual(card);
  for (const change of [
    { meta: { ...page.meta, publishedNo: 4 } },
    { meta: { ...page.meta, updatedAt: "2031-06-10T09:00:00.000Z" } },
    { owner: { ...page.owner, displayName: "另一名字" } },
    { layout: { ...page.layout, blocks: [] } },
  ]) {
    request.mockResolvedValueOnce(reply({ ...page, ...change }));
    expect(await confirmPublication(card)).toBeNull();
  }
  request.mockResolvedValueOnce(new Response(null, { status: 404 }));
  expect(await confirmPublication(card)).toBeNull();
});
