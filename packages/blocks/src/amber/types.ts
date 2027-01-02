/**
 * Amber 模板的数据结构（references/profile-template/profile-data.js 的形状），加上原型（prototypes/）里多出来的模块。
 * 渲染器只认这个结构；我们自己的 profileData（事实 + 版式）由 adapter.ts 转成它。
 */
export interface AmberImage {
  src: string;
  alt?: string;
  position?: string;
  fit?: "cover" | "contain";
}

/** 一行文字：字符串，或者夹着 {emphasis} 片段的数组 */
export type AmberLine = string | Array<string | { emphasis: string }>;

export interface AmberPreviewItem {
  title: string;
  note?: string;
  description?: string;
  href?: string;
  image?: AmberImage;
  featured?: boolean;
}

export interface AmberExperienceEntry {
  period?: string;
  start?: string;
  location?: string;
  title: string;
  role?: string;
  details?: AmberLine[];
  resources?: string;
  image?: AmberImage;
}

export interface AmberInterest {
  title: string;
  note?: string;
  description?: string;
  /** Amber 图标名（icons.ts 里有的那 23 个） */
  icon?: string;
  /** 有链接时标题可点（论文、仓库、演讲） */
  href?: string;
}

export interface AmberContact {
  title: string;
  subtitle?: string;
  headline?: string;
  headlineWithoutCodes?: string;
  topics?: string[];
  description?: string;
  /** 头像：真实头像，或默认头像（null = 用产品的方形卡通头像） */
  avatar?: AmberImage | null;
  qrCodes: Array<
    { title: string; kind?: string } & (
      { image: AmberImage; failed?: () => void } | { locked: () => void }
    )
  >;
  /** 没有 href 的是纯文字（例如只给部分人看的微信号） */
  links: Array<{ title: string; href?: string; choose?: () => void; locked?: boolean }>;
}

/** 独立联系服务只向正在查看主页的人交付资料，不写进画像或分享图。 */
export type LiveContact = Pick<AmberContact, "qrCodes" | "links">;

export interface AmberCloud {
  draft?: number;
  id: "strengths" | "traits" | "seeking" | "ask-me";
  title: string;
  label: string;
  /** 3–5 个词；词块的排法由个数和 pattern 决定 */
  words: Array<{ text: string; note?: string }>;
  icon: string;
}

export interface AmberData {
  name: string;
  /** 默认头像和联系面板插画的图片地址（不传用 DEFAULT_AVATAR_URLS） */
  avatarUrls?: { square?: string; circle?: string; rect?: string; contact?: string };
  /** 本人视图里：每个栏目（按 id）还有几条草稿未确认。访客视图没有这个字段 */
  drafts?: Record<string, number>;
  logo?: AmberImage;
  cover?: { greeting?: string; introduction?: string; motto?: string; mesh?: boolean };
  opening?: {
    title: string;
    updated?: string;
    greeting?: string;
    introduction?: string;
    shortcuts?: Array<{ id: string; title: string; note?: string; icon?: string }>;
  };
  about?: {
    title: string;
    subtitle?: string;
    portrait?: AmberImage | null;
    bioTitle?: string;
    /** 较长的简介：模板没有这一格，用几段正文放在基本信息上面 */
    bioText?: string[];
    facts?: Array<[string, string]>;
    current?: { title: string; role?: string; paragraphs?: string[] };
    tags?: string[];
    motto?: string;
  };
  social?: { title: string; subtitle?: string; items: AmberPreviewItem[] };
  clouds?: AmberCloud[];
  experience?: { title: string; subtitle?: string; entries: AmberExperienceEntry[] };
  /** 教育经历：沿用工作经历的时间线版式 */
  education?: { title: string; subtitle?: string; entries: AmberExperienceEntry[] };
  cases?: { title: string; subtitle?: string; items: AmberPreviewItem[] };
  featuredProject?: {
    title: string;
    subtitle?: string;
    name: string;
    lead?: string;
    role?: string;
    description?: string;
    href?: string;
    linkTitle?: string;
    image?: AmberImage;
    stats?: Array<[string, string]>;
  };
  products?: { title: string; subtitle?: string; items: AmberPreviewItem[] };
  /** “我能帮你什么”“本场想找”“可以问我”（列表形式）：沿用模板里“具体合作方式”的版式 */
  lists?: Array<{
    id: string;
    title: string;
    subtitle?: string;
    icon: string;
    items: AmberInterest[];
  }>;
  collaboration?: { title: string; subtitle?: string; items: AmberInterest[] };
  /** 技能与工具：沿用基本信息表的版式 */
  stack?: { title: string; rows: Array<[string, string]> };
  text?: Array<{ id: string; title?: string; markdown: string }>;
  stats?: {
    title: string;
    subtitle?: string;
    items: Array<{ value: string; label: string; basis?: string }>;
  };
  quote?: { title: string; subtitle?: string; text: string; by?: string };
  contact?: AmberContact;
  life?: {
    title: string;
    subtitle?: string;
    photos: Array<AmberImage & { caption?: string }>;
    interests: AmberInterest[];
  };
}

/** 页面上模块出现的顺序（可由调用方改，见 AmberOptions.order） */
export const DEFAULT_ORDER = [
  "opening",
  "about",
  "social",
  "clouds",
  "experience",
  "education",
  "cases",
  "featuredProject",
  "products",
  "lists",
  "collaboration",
  "stack",
  "text",
  "stats",
  "quote",
  "contact",
  "life",
] as const;
export type AmberModule = (typeof DEFAULT_ORDER)[number];
