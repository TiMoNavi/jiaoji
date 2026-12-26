import { MEDIA_SAMPLES, sampleProfile } from "@jiaoji/blocks";
import { ProfileData, type ProfileFact as Fact, type ProfileDataInput } from "@jiaoji/schema";
import { SAMPLES } from "../samples";

const amber = ProfileData.parse(SAMPLES.amber!.data);

/** 从 Amber 样例里取出某一种积木（可指定第几个、变体、是否去掉图片），做成只含这一块的画像 */
function fromAmber(
  type: string,
  o: {
    variant?: string;
    strip?: boolean;
    pick?: number;
    limit?: number;
    props?: Record<string, unknown>;
  } = {},
): ProfileData {
  const node = amber.layout.blocks.filter((b) => b.type === type)[o.pick ?? 0]!;
  const ids = node.factIds.slice(0, o.limit);
  const strip = (f: Fact): Fact => {
    if (!o.strip) return f;
    const data = { ...f.data };
    delete data.image;
    delete data.photo;
    delete data.preview;
    return { ...f, data };
  };
  const facts = amber.facts.filter((f) => ids.includes(f.id)).map(strip);
  const props = { ...node.props, ...o.props };
  if (o.strip) delete props.portrait;
  // 联系面板的插画：样例里不指定，看统一的“Hi!”插画
  if (type === "contact") delete props.avatar;
  return ProfileData.parse({
    ...amber,
    owner: o.strip ? { ...amber.owner, avatar: undefined } : amber.owner,
    layout: {
      ...amber.layout,
      blocks: [{ ...node, factIds: ids, variant: o.variant, props }],
    },
    facts,
  });
}

const fromSample = (key: string) => ProfileData.parse(MEDIA_SAMPLES[key]!.data);
/** 样例里的封面不是要看的积木，去掉 */
const withoutCover = (p: ProfileData): ProfileData => ({
  ...p,
  layout: { ...p.layout, blocks: p.layout.blocks.filter((b) => b.type !== "cover") },
});

type Entry = { label: string; note?: string; profile: ProfileData; channels?: boolean };
export const custom = (
  title: string,
  type: string,
  variant: string | undefined,
  seeds: Parameters<typeof sampleProfile>[3],
) =>
  withoutCover(ProfileData.parse(sampleProfile(title, type, variant, seeds) as ProfileDataInput));

export type Group = { id: string; title: string; summary: string; entries: Entry[] };
export const profileGroups: Group[] = [
  {
    id: "cover",
    title: "封面 cover",
    summary: "名字 + 两行定位 + 开场段 + 座右铭；右边是照片，没有照片时是网络图。",
    entries: [
      { label: "hero · 有照片", profile: fromAmber("cover") },
      {
        label: "hero · 没照片（网络图）",
        note: "纯排版 + 右侧一个淡紫色的网络图",
        profile: fromAmber("cover", { strip: true }),
      },
      { label: "compact · 紧凑（不带图形）", profile: fromAmber("cover", { variant: "compact" }) },
    ],
  },
  {
    id: "about",
    title: "关于我 about",
    summary: "身份卡（照片或生成头像）+ 基本信息图标行 + 现在在做 + 座右铭。",
    entries: [
      { label: "table · 有照片", profile: fromAmber("about") },
      {
        label: "table · 没照片",
        note: "没有头像：默认头像（像素风小人）",
        profile: fromAmber("about", { strip: true }),
      },
      { label: "cards · 信息做成卡片", profile: fromAmber("about", { variant: "cards" }) },
    ],
  },
  {
    id: "experience",
    title: "经历 experience",
    summary:
      "每段一张卡：组织、角色、时间地点、要点（数字自动强调）、核心资源。有配图用相片，没有用年份水印。",
    entries: [
      { label: "timeline · 有配图", profile: fromAmber("experience", { limit: 2 }) },
      {
        label: "timeline · 没配图",
        note: "组织字母方块 + 年份水印",
        profile: fromAmber("experience", { limit: 2, strip: true }),
      },
      {
        label: "compact · 紧凑",
        profile: fromAmber("experience", { variant: "compact", limit: 3, strip: true }),
      },
      {
        label: "cards · 并排卡片",
        profile: fromAmber("experience", { variant: "cards", limit: 3, strip: true }),
      },
    ],
  },
  {
    id: "projects",
    title: "作品与案例 projects",
    summary: "按条数和照片情况自动换版式；也可以显式指定 case / product / list。",
    entries: [
      { label: "照片多（3/3）", profile: withoutCover(fromSample("projects-rich")) },
      { label: "照片少（1/3）", profile: withoutCover(fromSample("projects-some")) },
      {
        label: "没照片（0/3）",
        note: "整卡是生成画面，文字浮在磨砂面板上",
        profile: withoutCover(fromSample("projects-none")),
      },
      {
        label: "只有 1 条 · 有图",
        note: "横向大卡",
        profile: withoutCover(fromSample("projects-one-photo")),
      },
      { label: "只有 1 条 · 没图", profile: withoutCover(fromSample("projects-one")) },
      { label: "case · 海报式案例（带指标）", profile: fromAmber("projects", { variant: "case" }) },
      {
        label: "product · 缩略图墙",
        profile: fromAmber("projects", { variant: "product", pick: 1 }),
      },
      { label: "list · 列表", profile: fromAmber("projects", { variant: "list" }) },
    ],
  },
  {
    id: "featured",
    title: "核心项目 featured",
    summary: "大标题 + 个人角色 + 数据卡（每个数字带口径）+ 长描述。",
    entries: [
      { label: "spotlight · 有图", profile: fromAmber("featured") },
      {
        label: "spotlight · 没图",
        note: "生成画面 + 标题水印",
        profile: fromAmber("featured", { strip: true }),
      },
    ],
  },
  {
    id: "offers",
    title: "能给 offers",
    summary: "编号卡片；每条标明依据来自哪段经历或作品。",
    entries: [
      { label: "list · 3 条", profile: fromAmber("offers", { limit: 3 }) },
      { label: "list · 1 条", profile: fromAmber("offers", { limit: 1 }) },
      { label: "chips · 标签", profile: fromAmber("offers", { variant: "chips" }) },
    ],
  },
  {
    id: "seeking",
    title: "这次来 / 本场想找 seeking",
    summary: "一条时是大面板（大字 + 话题标签），多条是卡片。D22 之后由 purpose 接手。",
    entries: [
      {
        label: "1 条 · 带话题",
        profile: custom("这次来", "seeking", undefined, [
          {
            block: "seeking",
            role: "seek",
            text: "这次来",
            data: {
              title: "想看看其他队伍怎么处理端侧视觉，也想找人一起把小车做出来",
              detail: "端侧视觉 · 组队",
              status: "open",
            },
          },
        ]),
      },
      { label: "多条 · 卡片", profile: fromAmber("seeking") },
    ],
  },
  {
    id: "collaboration",
    title: "合作方式 collaboration",
    summary: "图标方块 + 标题 + 一句话 + 说明。",
    entries: [
      { label: "cards · 4 项", profile: fromAmber("collaboration") },
      { label: "cards · 2 项", profile: fromAmber("collaboration", { limit: 2 }) },
      { label: "list · 列表", profile: fromAmber("collaboration", { variant: "list", limit: 3 }) },
    ],
  },
  {
    id: "interests",
    title: "兴趣 interests",
    summary: "按照片情况自动换三套版式。",
    entries: [
      { label: "照片多（4/4）· 马赛克", profile: withoutCover(fromSample("interests-rich")) },
      { label: "照片少（1/4）· 横向卡片", profile: withoutCover(fromSample("interests-some")) },
      {
        label: "没照片（0/4）· 字体卡",
        note: "各自色相 + 描边大字母",
        profile: withoutCover(fromSample("interests-none")),
      },
      {
        label: "list · 显式指定列表",
        profile: fromAmber("interests", { variant: "list", limit: 3 }),
      },
    ],
  },
  {
    id: "gallery",
    title: "照片墙 gallery",
    summary: "按张数自动换版式；没有照片就不出现。",
    entries: [
      { label: "1 张 · 单图", profile: withoutCover(fromSample("gallery-1")) },
      { label: "2 张 · 并排", profile: withoutCover(fromSample("gallery-2")) },
      { label: "3 张 · 马赛克", profile: withoutCover(fromSample("gallery-3")) },
      { label: "6 张 · 瀑布流", profile: withoutCover(fromSample("gallery-6")) },
      { label: "row · 显式指定横滑", profile: fromAmber("gallery", { variant: "row" }) },
    ],
  },
  {
    id: "links",
    title: "外链 links",
    summary: "预览图 ≥ 2 张用图卡；否则行卡（平台图标 + 域名）。",
    entries: [
      { label: "previews · 有预览图", profile: fromAmber("links") },
      { label: "previews · 没预览图（行卡）", profile: fromAmber("links", { strip: true }) },
      {
        label: "list · 列表",
        profile: fromAmber("links", { variant: "list", strip: true, limit: 3 }),
      },
    ],
  },
  {
    id: "contact",
    title: "联系入口 contact",
    summary: "只有标题、话题和入口；联系渠道由联系方式服务按权限提供，不在页面数据里。",
    entries: [
      { label: "没有渠道（权限不够 / 本人没填）· 只有“想认识 TA”", profile: fromAmber("contact") },
      {
        label: "有渠道 · 二维码 + 链接行（渠道由联系方式服务按权限传入）",
        note: "二维码是不可扫描的示意图",
        profile: fromAmber("contact"),
        channels: true,
      },
    ],
  },
];
