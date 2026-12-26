/**
 * “照片情况”样例：同一个积木，照片多 / 照片少 / 没照片 / 不同张数，渲染出不同的版式。
 * 用于开发预览（/dev/profile/media/…）和测试。纯虚构；图片是 /mock-media/ 的占位图。
 */
import type { ProfileDataInput } from "@jiaoji/schema";
import type { ContactChannel } from "../context";

const DIGITS = "23456789";
const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz";
/** n → 合法的 base58 短 ID 片段 */
const code = (n: number, len: number, alphabet = ALPHA) => {
  let s = "";
  for (let i = 0; i < len; i++) s = alphabet[(n * 7 + i * 3) % alphabet.length] + s;
  return s;
};
let counter = 0;
const fid = () => `f_${code(++counter, 4)}${code(counter, 4, DIGITS)}`;
const bid = () => `b_${code(++counter, 3)}${code(counter, 3, DIGITS)}`;

const photo = (name: string, alt: string) => ({ src: `/mock-media/sample/${name}.jpg`, alt });

export type SampleFactSeed = {
  block: string;
  role: string;
  text: string;
  data: Record<string, unknown>;
};

function sampleCover(cover: string) {
  return {
    id: cover,
    role: "identity",
    block: "cover",
    text: "示例",
    data: { headline: "周末做点小东西，平时爱折腾各种爱好" },
    source: { kind: "interview" },
    status: "confirmed",
  };
}

export function sampleProfile(
  title: string,
  type: string,
  variant: string | undefined,
  seeds: SampleFactSeed[],
): ProfileDataInput {
  counter = 0;
  const cover = fid();
  const facts = seeds.map((s) => ({ ...s, id: fid() }));
  return {
    schemaVersion: 2,
    owner: { handle: "sample-0001", displayName: "阿远（示例）" },
    scope: "global",
    lens: "casual",
    layout: {
      template: "manual",
      theme: { name: "default", accent: "#6830db", cover: "grid" },
      blocks: [
        { id: bid(), type: "cover", factIds: [cover], props: { style: "grid" } },
        {
          id: bid(),
          type,
          title,
          ...(variant ? { variant } : {}),
          factIds: facts.map((f) => f.id),
        },
      ],
    },
    facts: [
      sampleCover(cover),
      ...facts.map((f) => ({
        ...f,
        source: { kind: "interview" as const },
        status: "confirmed" as const,
      })),
    ] as ProfileDataInput["facts"],
  };
}

const INTERESTS = [
  ["骑行", "outdoor", "周末环湖 60 公里", "从入门车换到公路车，现在固定一周一次。"],
  ["黑胶", "music", "收了 80 多张", "爵士和城市流行为主，欢迎来交换。"],
  ["做饭", "food", "只做一道拿手菜", "番茄牛腩，调味有自己的小配方。"],
  ["电影", "film", "每月看四部", "最近在补侯孝贤。"],
] as const;

const interestFacts = (withPhoto: number): SampleFactSeed[] =>
  INTERESTS.map(([title, icon, note, description], i) => ({
    block: "interests",
    role: "interest",
    text: `兴趣：${title}`,
    data: {
      title,
      icon,
      note,
      description,
      links: [],
      ...(i < withPhoto ? { photo: photo(`interest-${i}`, `${title}的照片`) } : {}),
    },
  }));

const galleryFacts = (n: number): SampleFactSeed[] =>
  Array.from({ length: n }, (_, i) => ({
    block: "gallery",
    role: "interest",
    text: `照片 ${i + 1}`,
    data: {
      image: photo(`gallery-${i}`, `照片 ${i + 1}`),
      caption: ["环湖", "后院", "黑胶", "厨房", "山顶", "夜景"][i % 6],
    },
  }));

const PROJECTS = [
  ["桌游规则小册", "和朋友一起做的合作类桌游，三个人完成", "prototype"],
  ["环湖骑行路书", "把常骑的路线整理成路书，附补给点", "launched"],
  ["黑胶交换小站", "一个小程序，周末在市集摆摊用", "beta"],
] as const;

const projectFacts = (n: number, withPhoto: number): SampleFactSeed[] =>
  PROJECTS.slice(0, n).map(([title, description, stage], i) => ({
    block: "projects",
    role: "evidence",
    text: `作品：${title}`,
    data: {
      title,
      description,
      stage,
      contribution: i === 0 ? "individual" : "core",
      stack: i === 0 ? ["规则设计", "排版"] : ["地图", "路书"],
      ...(i < withPhoto ? { image: photo(`project-${i}`, `${title}截图`) } : {}),
    },
  }));

/** 名字 → 样例；“块-照片情况” */
export const MEDIA_SAMPLES: Record<string, { label: string; data: ProfileDataInput }> = {
  "interests-rich": {
    label: "兴趣 · 照片多（4/4）",
    data: sampleProfile("日常兴趣", "interests", undefined, interestFacts(4)),
  },
  "interests-some": {
    label: "兴趣 · 照片少（1/4）",
    data: sampleProfile("日常兴趣", "interests", undefined, interestFacts(1)),
  },
  "interests-none": {
    label: "兴趣 · 没照片（0/4）",
    data: sampleProfile("日常兴趣", "interests", undefined, interestFacts(0)),
  },
  "gallery-1": {
    label: "照片墙 · 1 张",
    data: sampleProfile("生活照片", "gallery", undefined, galleryFacts(1)),
  },
  "gallery-2": {
    label: "照片墙 · 2 张",
    data: sampleProfile("生活照片", "gallery", undefined, galleryFacts(2)),
  },
  "gallery-3": {
    label: "照片墙 · 3 张",
    data: sampleProfile("生活照片", "gallery", undefined, galleryFacts(3)),
  },
  "gallery-6": {
    label: "照片墙 · 6 张",
    data: sampleProfile("生活照片", "gallery", undefined, galleryFacts(6)),
  },
  "projects-rich": {
    label: "作品 · 照片多（3/3）",
    data: sampleProfile("做过的东西", "projects", undefined, projectFacts(3, 3)),
  },
  "projects-some": {
    label: "作品 · 照片少（1/3）",
    data: sampleProfile("做过的东西", "projects", undefined, projectFacts(3, 1)),
  },
  "projects-none": {
    label: "作品 · 没照片（0/3）",
    data: sampleProfile("做过的东西", "projects", undefined, projectFacts(3, 0)),
  },
  "projects-one": {
    label: "作品 · 只有 1 条（无图）",
    data: sampleProfile("做过的东西", "projects", undefined, projectFacts(1, 0)),
  },
  "projects-one-photo": {
    label: "作品 · 只有 1 条（有图）",
    data: sampleProfile("做过的东西", "projects", undefined, projectFacts(1, 1)),
  },
};

/**
 * 示例联系渠道（虚构；二维码没给图，渲染端用“不可扫描”的示意图）。
 * 真实渠道由联系方式服务按访问者权限提供，不在 profileData 里。
 */
export const SAMPLE_CHANNELS: ContactChannel[] = [
  { id: "ch-wechat", kind: "wechat", label: "微信", note: "备注“来自交集”" },
  { id: "ch-feishu", kind: "feishu", label: "飞书" },
  { id: "ch-community", kind: "community", label: "AI 同好交流", note: "每周一晚 8 点开聊" },
  { id: "ch-site", kind: "link", label: "个人网站", href: "https://example.com/site" },
  { id: "ch-xhs", kind: "link", label: "小红书 · 示例号", href: "https://example.com/xhs" },
  { id: "ch-mail", kind: "email", label: "邮箱", value: "hello@example.com" },
];
