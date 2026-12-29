import type { ProfileFact as Fact, ProfileData } from "@jiaoji/schema";
import type { ContactChannel } from "../../context";
import type { PageModel, Section } from "../../model";
import {
  DEFAULT_ORDER,
  type AmberData,
  type AmberModule,
  type AmberImage,
  type LiveContact,
} from "../types";

/**
 * 我们的 profileData（事实 + 版式）→ Amber 渲染器要的数据。
 *
 * 这里是“选哪个模块、放什么内容”的全部规则，集中在 AmberOptions 里，要改不用动渲染器：
 * - 词块：3–5 个词才排成词块（cloudMin / cloudMax），否则退成标签行或列表；
 * - 作品：版式写 `case` 走“合作案例”（竖版海报），其余走“作品与产品”；
 * - 栏目默认标题和副标题（titles）可以整体替换，按镜头换语气；
 * - 栏目顺序（order）：默认是模板的顺序，按活动类型可以换（比如黑客松把“能给”“这次来”提前）。
 * 页面里出现什么内容由 buildPageModel 决定（已按访问者裁剪、草稿只在本人视图）；
 * 本文件不判断权限，也不读联系方式：联系渠道由调用方按访问者权限筛好后传进来（D23）。
 */
export interface AmberOptions {
  /** 词块的个数范围；seeking / ask_me 在范围内且词都够短时才排成词块 */
  cloudMin: number;
  cloudMax: number;
  /** 一个词最长几个字（词块的方块放不下长句） */
  cloudWordMax: number;
  /** 默认头像、联系面板插画的图片地址（不传用 DEFAULT_AVATAR_URLS） */
  avatarUrls?: AmberData["avatarUrls"];
  /** 是否在首页里放快捷入口 */
  shortcuts: boolean;
  /** 栏目顺序；没列出的栏目不显示 */
  order: readonly AmberModule[];
  /** 栏目默认标题 / 副标题（节点里写了就用节点的） */
  titles: Partial<Record<string, { title: string; subtitle?: string }>>;
}

export const DEFAULT_AMBER_OPTIONS: AmberOptions = {
  cloudMin: 3,
  cloudMax: 5,
  cloudWordMax: 12,
  shortcuts: true,
  order: DEFAULT_ORDER,
  titles: {
    about: { title: "关于我", subtitle: "About me" },
    links: { title: "常用链接", subtitle: "Find me online" },
    experience: { title: "工作经历", subtitle: "Experience" },
    education: { title: "教育经历", subtitle: "Education" },
    awards: { title: "奖项与证书" },
    languages: { title: "语言" },
    publications: { title: "论文" },
    talks: { title: "演讲与采访" },
    repos: { title: "开源仓库" },
    bookshelf: { title: "书影音" },
    places: { title: "地点" },
    cases: { title: "合作案例" },
    projects: { title: "作品与产品", subtitle: "A few things in progress" },
    featured: { title: "核心项目" },
    offers: { title: "我能帮你什么" },
    seeking: { title: "本场想找" },
    purpose: { title: "这次来", subtitle: "Why I\u2019m here" },
    ask_me: { title: "可以问我" },
    strengths: { title: "我擅长的事" },
    traits: { title: "我的特点" },
    stack: { title: "技能与工具" },
    collaboration: { title: "具体合作方式", subtitle: "How we can work together" },
    interests: { title: "生活与兴趣", subtitle: "Off the clock" },
    stats: { title: "一些数字", subtitle: "At a glance" },
    quote: { title: "一句话", subtitle: "In my words" },
    contact: { title: "联系我", subtitle: "Happy to connect" },
  },
};

/** 我们的积木图标名（lucide）→ Amber 自带的 23 个图标里最接近的一个；没有就不画图标 */
const ICON_OF: Record<string, string> = {
  Coffee: "coffee",
  CupSoda: "coffee",
  Plane: "plane",
  Mountain: "plane",
  Map: "plane",
  Camera: "camera",
  Film: "camera",
  Video: "camera",
  Music: "music",
  Disc3: "music",
  Headphones: "music",
  Guitar: "music",
  Utensils: "food",
  CookingPot: "food",
  Mic: "mic",
  Presentation: "presentation",
  Calendar: "calendar",
  Layers: "layers",
  Handshake: "handshake",
  Heart: "heart",
  Wrench: "tool",
  Store: "store",
};
export function amberIcon(name?: string): string | undefined {
  if (!name) return undefined;
  const key = name.replace(/(^|[-_ ])(\w)/g, (_, __, c: string) => c.toUpperCase());
  return ICON_OF[key] ?? ICON_OF[name];
}

export interface AdapterContext {
  owner: ProfileData["owner"];
  mediaUrl: (mediaId: string) => string;
  ownerView: boolean;
  channels: ContactChannel[];
  liveContact?: LiveContact;
  eventNeeds?: readonly string[];
}

export type ImageReference =
  | { src?: string; mediaId?: string; alt?: string; position?: string; fit?: "cover" | "contain" }
  | undefined;

export function imageOf(ref: ImageReference, ctx: AdapterContext): AmberImage | undefined {
  if (!ref) return undefined;
  const src = ref.src ?? (ref.mediaId ? ctx.mediaUrl(ref.mediaId) : undefined);
  if (!src) return undefined;
  return { src, alt: ref.alt ?? "", position: ref.position, fit: ref.fit };
}

export interface AdapterState {
  profile: ProfileData;
  context: AdapterContext;
  model: PageModel;
  options: AmberOptions;
  data: AmberData;
  lists: NonNullable<AmberData["lists"]>;
}

export const factData = <T>(f: Fact) => f.data as T;
export const sectionsOf = (model: PageModel, type: string) =>
  model.sections.filter((s) => s.node.type === type);
export const factsOf = (model: PageModel, type: string) =>
  sectionsOf(model, type).flatMap((s) => s.facts);
// 早期快填把字段名写成了标题。这个标签不说明内容，也不能充当作品名或依据。
export function contentTitle(...values: Array<string | undefined>) {
  return values.find(
    (value) => value?.trim() && !/^(?:我做过的事|我负责的部分|我能负责的部分)$/u.test(value.trim()),
  );
}
export const titleOf = (s: Section | undefined, key: string, options: AmberOptions) => ({
  title: contentTitle(s?.node.title, options.titles[key]?.title) ?? "",
  subtitle: s?.node.subtitle || options.titles[key]?.subtitle,
});

/**
 * 描述类字段没填时，用事实的原文补上，页面上不至于只剩一行标题。
 * 原文常以“标题：”开头，去掉重复的前缀；和标题一样、或只剩标点的不要。
 */
export function bodyOf(f: Fact, ...titles: Array<string | undefined>): string | undefined {
  let t = (f.text ?? "").trim();
  for (const title of titles) {
    if (!title) continue;
    if (t === title) return undefined;
    if (t.startsWith(title)) t = t.slice(title.length).replace(/^[\s:：,，、;；—–-]+/u, "");
  }
  return t.length > 1 ? t : undefined;
}
