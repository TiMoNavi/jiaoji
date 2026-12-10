/**
 * Amber 的 profileData v2 样例。
 *
 * 来源：references/profile-template/profile-data.js（已获授权，见 amber-license.txt）。
 * 只在授权范围内使用：仅限本仓库内的开发和测试，不得用于对外演示、公开截图。
 *
 * 转换说明：
 * - 联系二维码（微信、飞书、社群）和邮箱是联系方式，**不进画像数据**，由联系方式服务另存（07）。
 *   这里的 contact 积木只保留标题、描述和话题。
 * - 盖洛普优势属于 P2 积木 strengths，尚未注册；等 20 / 25 加上后再补进本样例。
 *   原文里“长期 open to 黑客松共创，视频播客采访机会”转成了本场想找（示例活动范围）。
 * - offers 由各段经历的“核心资源”整理而来，并通过 backedBy 挂回对应经历。
 * - 图片使用 /mock-media/amber/… 占位路径；正式数据只用 mediaId。
 */
import type { FactInput, LayoutNode, ProfileDataInput, SourceRef } from "@jiaoji/schema";
import { SAMPLE_EVENT_ID } from "../events/hackathon";
import { mockBlockId, mockFactId } from "../ids";

const F = (n: number) => mockFactId("Amber", n);
const B = (n: number) => mockBlockId("Amb", n);
const img = (name: string, alt: string, position?: string) => ({
  src: `/mock-media/amber/${name}`,
  alt,
  ...(position ? { position } : {}),
});

/** 材料：Amber 的个人说明书（模拟的材料 ID） */
const FILE = "a3c1f6de-6b0e-4f7e-9d2a-5e1b7c9a0f11";
const fromFile = (page: number): SourceRef => ({ kind: "file", materialId: FILE, page });
const fromSite: SourceRef = { kind: "link", url: "https://amberhuang.world/" };

type Draft = Omit<FactInput, "id" | "status"> & { status?: FactInput["status"] };
const facts: FactInput[] = [];
const fact = (block: string, f: Omit<Draft, "block">): string => {
  const id = F(facts.length);
  facts.push({ status: "confirmed", ...f, block, id });
  return id;
};

/* ----------------------------------- 封面 ----------------------------------- */
const cover = fact("cover", {
  role: "identity",
  text: "在内容、达人和 AI 的交叉处做品牌增长",
  data: {
    greeting: "Hello,",
    headline: "I’m Amber — building brand growth at the intersection of content, creators, and AI.",
    motto: "The best ideas live where data meets the human.",
    intro: "我是 Amber，很高兴认识你！",
  },
  source: fromFile(1),
});

/* ----------------------------------- 关于 ----------------------------------- */
const about = [
  fact("about", {
    role: "identity",
    text: "怎么叫我：Amber / 加七",
    data: { kind: "info", label: "怎么叫我", value: "Amber / 加七" },
    source: fromFile(1),
  }),
  fact("about", {
    role: "identity",
    text: "坐标：上海",
    data: { kind: "info", label: "坐标", value: "上海" },
    // 示例：所在城市只给登录用户看
    audience: "members",
    source: fromFile(1),
  }),
  fact("about", {
    role: "style",
    text: "MBTI：ENFJ / ESFJ，双鱼座（自填）",
    data: { kind: "info", label: "MBTI", value: "ENFJ / ESFJ，双鱼座" },
    source: fromFile(1),
  }),
  fact("about", {
    role: "identity",
    text: "毕业院校：深圳中学 → 深圳大学 → 南加州大学",
    data: { kind: "info", label: "毕业院校", value: "深圳中学 → 深圳大学 → 南加州大学" },
    source: fromFile(1),
  }),
  fact("about", {
    role: "identity",
    text: "工作经历：Tiktal 出海营销 → 美团、bilibili 美食区内容运营",
    data: {
      kind: "info",
      label: "工作经历",
      value: "Tiktal 出海营销 → 美团、bilibili 美食区内容运营",
    },
    source: fromFile(1),
  }),
  fact("about", {
    role: "now",
    text: "现在在 Noumena 做融资公关、商业运营（AI Transformation Expert）",
    data: {
      kind: "now",
      title: "现在在做什么",
      position: "AI Transformation Expert @ Noumena AI",
      paragraphs: [
        "现在在 Noumena 做融资公关、商业运营。",
        "我们是一家聚焦营销增长智能（Growth Intelligence）的 AI 科技公司。",
        "用技术专家+业务专家驻场的模式，扎根在企业内部做 AI 营销转型，我们是能交付增长成果的 FDE。",
      ],
    },
    source: fromFile(1),
  }),
  fact("about", {
    role: "interest",
    text: "标签：AI 营销、内容运营、美股投资、Claude Code 重度用户、USC Trojan",
    data: {
      kind: "tags",
      tags: ["AI 营销", "内容运营", "美股投资", "Claude Code 重度用户", "USC Trojan"],
    },
    source: fromFile(1),
  }),
  fact("about", {
    role: "style",
    text: "座右铭：保持对生活的感知力与必将抵达的野心",
    data: { kind: "motto", motto: "保持对生活的感知力与必将抵达的野心" },
    source: fromFile(1),
  }),
];

/* ----------------------------------- 外链 ----------------------------------- */
const links = [
  fact("links", {
    role: "link",
    text: "个人网站 amberhuang.world",
    data: {
      title: "个人网站",
      href: "https://amberhuang.world/",
      platform: "website",
      preview: img("social-1.png", "个人网站预览"),
    },
    source: fromSite,
  }),
  fact("links", {
    role: "link",
    text: "小红书 · 加七个七",
    data: {
      title: "小红书 · 加七个七",
      href: "https://www.xiaohongshu.com/user/profile/5a7ec184e8ac2b2c764cc983",
      platform: "xiaohongshu",
      preview: img("social-2.png", "小红书主页预览"),
    },
    source: fromFile(2),
  }),
  fact("links", {
    role: "link",
    text: "LinkedIn",
    data: {
      title: "LinkedIn",
      href: "https://www.linkedin.com/in/hiamberhuang/",
      platform: "linkedin",
      preview: img("social-3.png", "LinkedIn 主页预览"),
    },
    source: fromFile(2),
  }),
  fact("links", {
    role: "link",
    text: "Bonjour 主页",
    data: { title: "Bonjour", href: "https://bonjour.bio/zt4jlx", platform: "bonjour" },
    source: fromFile(2),
  }),
];

/* ----------------------------------- 经历 ----------------------------------- */
const expNoumena = fact("experience", {
  role: "evidence",
  text: "Noumena · AI 转型专家（2026 至今，上海）：负责融资公关，对外发声的出口",
  data: {
    period: "2026 至今",
    start: "2026",
    location: "上海",
    organization: "Noumena",
    title: "AI 转型专家",
    details: [
      "融资公关：公司对外发声的出口，融资通稿、媒体计划、CEO 播客、技术联创访谈，自己拉 CEO、CTO 写官网。",
    ],
    resources: "AI 博主网络、AI 展会活动（黑客松、WAIC 等）",
    image: img("experience/noumena.jpg", "Noumena 工作经历配图", "50% 35%"),
  },
  source: fromFile(3),
});
const expBili = fact("experience", {
  role: "evidence",
  text: "Bilibili · 高级达人营销（2025–2026，上海）：操盘美食文化 IP、联动央视春晚直播",
  data: {
    period: "2025–2026",
    start: "2025",
    location: "上海",
    organization: "Bilibili",
    title: "高级达人营销",
    details: [
      [
        "操盘「跟着老高吃东西」美食文化 IP，",
        { emphasis: "千万级曝光" },
        "、全站「美食区知识 UP 主」心智第一。",
      ],
      [
        "联动 bilibili × 央视春晚，",
        { emphasis: "18 场直播、百万级进房、48 小时全站 Top10" },
        "。",
      ],
    ],
    resources: "B 站头部 UP 主资源、UP 主签约合作",
  },
  source: fromFile(3),
});
const expMeituan = fact("experience", {
  role: "evidence",
  text: "美团点评 · 内容运营（2024–2025，上海）：小城出行 IP 与必吃榜个性测试",
  data: {
    period: "2024–2025",
    start: "2024",
    location: "上海",
    organization: "美团点评",
    title: "内容运营",
    details: [
      [
        "操盘「风味小城出道计划」小城出行 IP，拉动话题下 ",
        { emphasis: "UGC 投稿 2w+，突破 2 亿浏览" },
        "，跑通文旅合作变现。",
      ],
      ["上线「我的必吃榜美食报告」个性测试，", { emphasis: "1.4 亿曝光" }, "，分享量超历史水平。"],
    ],
    resources: "大众点评笔记内容合作、必吃榜商务合作",
    image: img("experience/meituan.jpg", "美团点评工作经历配图"),
  },
  source: fromFile(3),
});
const expTiktal = fact("experience", {
  role: "evidence",
  text: "TIKTAL · 出海达人营销（2023–2024，伦敦）：APAC 市场 0→1 冷启动",
  data: {
    period: "2023–2024",
    start: "2023",
    location: "伦敦",
    organization: "TIKTAL",
    title: "出海达人营销",
    details: [
      "APAC 市场 0→1 冷启动，通过 LinkedIn / X / Reddit / 线下展会多渠道商业拓展。",
      "操盘元气森林、TEMU、Pop Mart、PetSmart 等百万美元级 KA 战役。",
    ],
    resources: "TikTok 达人、电商 agency、MCN 资源",
  },
  source: fromFile(4),
});
const expCbs = fact("experience", {
  role: "evidence",
  text: "CBS News 8 · TEGNA · Digital Marketing Intern（2022，圣地亚哥）",
  data: {
    period: "2022",
    start: "2022",
    location: "圣地亚哥",
    organization: "CBS News 8 · TEGNA",
    title: "Digital Marketing Intern",
    contribution: "member",
    details: [
      "Web & app ad modules at CBS News 8. Twitter / Meta campaigns drove 100k+ flow. Operated Comic-Con + Pride coverage.",
    ],
  },
  source: fromFile(4),
});
const expUsc = fact("experience", {
  role: "evidence",
  text: "PandaPal 联合创始人 + USC Annenberg 数字媒体硕士：搭建海外学生社群",
  data: {
    organization: "PandaPal 创始人 + USC Annenberg 数字媒体硕士",
    title: "联合创始人",
    contribution: "core",
    details: [
      [
        "搭建海外学生社群：",
        { emphasis: "4 万用户、1,000+ 校园大使、100+ 社群、80+ 品牌合作" },
        "（客单 $1k），全程零广告预算。",
      ],
      "运营校园求职中心：USC Dornsife + Annenberg GA，创建 USC 最大的秋招数据库，办 FMCG / Tech 行业 panel。",
      "海外大厂 / 创业实习：CBS 8、泡泡玛特、Think Academy（北美学而思）、VLTED。",
    ],
    resources: "洛杉矶校园活动冷启、电影节资源、本地生活 MCN",
    image: img("experience/usc.jpg", "USC Annenberg 经历配图", "50% 42%"),
  },
  source: fromFile(5),
});

/* --------------------------------- 能给（整理） --------------------------------- */
const offers = [
  fact("offers", {
    role: "offer",
    text: "对接 AI 博主网络和 AI 展会活动（黑客松、WAIC 等）",
    data: {
      title: "对接 AI 博主网络和 AI 展会活动",
      description: "黑客松、WAIC 等",
      backedBy: [expNoumena],
    },
    source: fromFile(3),
  }),
  fact("offers", {
    role: "offer",
    text: "B 站头部 UP 主资源、大众点评内容与必吃榜商务合作",
    data: {
      title: "B 站 UP 主与大众点评内容合作",
      description: "B 站头部 UP 主资源与签约合作；大众点评笔记内容合作、必吃榜商务合作。",
      backedBy: [expBili, expMeituan],
    },
    source: fromFile(3),
  }),
  fact("offers", {
    role: "offer",
    text: "出海达人营销：TikTok 达人、电商 agency、MCN 资源",
    data: {
      title: "出海达人营销资源",
      description: "TikTok 达人、电商 agency、MCN 资源。",
      backedBy: [expTiktal],
    },
    source: fromFile(4),
  }),
];

/* ----------------------------------- 案例 ----------------------------------- */
const cases = [
  ["Rednote × Think Academy", "−38% lead cost · 2.4× enrollment", "case-xhs.webp"],
  ["TikTok × PetSmart", "CTR 8 → 20% · 30k UGC", "case-tiktok.webp"],
  ["Bilibili × CCTV Live", "1M+ live · Top 10 site-wide", "case-bilibili.webp"],
].map(([title, note, file]) =>
  fact("projects", {
    role: "evidence",
    text: `合作案例：${title}（${note}）`,
    data: { title, note, href: "https://amberhuang.world/#cases", image: img(file!, "") },
    source: fromSite,
  }),
);

/* --------------------------------- 核心项目 --------------------------------- */
const featured = fact("featured", {
  role: "evidence",
  text: "PandaPal：USC 学生社群，18 个月 4 万用户，零广告预算",
  data: {
    name: "PandaPal",
    lead: "On campus,\nI founded",
    // 原文中合伙人的姓名按 02 第 7 节默认不写
    position: "USC Annenberg Capstone · 联合创始人",
    description:
      "A USC student community I co-founded for my capstone — 40k users in 18 months, zero ad budget. The cold-start that taught me how a brand actually gets discovered when you can't pay for reach.",
    image: img("pandapal-video.png", "PandaPal 应用预览"),
    stats: [
      { value: "40k+", label: "用户 · 零广告预算", basis: "18 个月累计" },
      { value: "1k+", label: "校园大使" },
      { value: "100+", label: "活跃社群" },
      { value: "80+", label: "品牌合作" },
    ],
  },
  source: fromFile(5),
});

/* --------------------------------- 产品铺 --------------------------------- */
const products = [
  [
    "AI 变现",
    "系列持续更新中",
    "https://www.xiaohongshu.com/explore/6a47a9f0000000001503d691",
    "product-1.png",
  ],
  [
    "跳槽灵感",
    "嘉宾持续招募中",
    "https://www.xiaohongshu.com/explore/69dbcdf8000000002301f99b",
    "product-2.png",
  ],
  ["AI 日报", "每日更新", "https://hiamberhuang.github.io/frontier/", "product-3.png"],
  ["学习资源", "每周更新", "https://hiamberhuang.github.io/bookshelf/", "product-4.png"],
].map(([title, note, href, file]) =>
  fact("projects", {
    role: "evidence",
    text: `产品铺：${title}（${note}）`,
    data: {
      title,
      note,
      href,
      image: img(file!, ""),
      contribution: "individual",
      stage: "launched",
    },
    source: fromFile(6),
  }),
);

/* --------------------------------- 合作方式 --------------------------------- */
const collaboration = [
  ["Coffee Chat", "coffee", "线上线下都乐意", "聊 AI 重构营销、内容生态、达人营销、美股量化。"],
  ["播客录制", "mic", "采访 / 嘉宾都 OK", "探讨 AI 营销落地、达人生态与个人品牌。"],
  ["展会合作", "calendar", "欢迎主办方合作洽谈", "AI / 营销类展会的分享、圆桌、展台联动。"],
  ["公开演讲", "presentation", "校园、企业皆可", "聚焦 AI 求职、出海与创业方向的 workshop。"],
].map(([title, icon, note, description]) =>
  fact("collaboration", {
    role: "offer",
    text: `合作方式：${title}，${description}`,
    data: { title, icon, note, description },
    source: fromFile(7),
  }),
);

/* ---------------------------- 本场想找（示例活动） ---------------------------- */
const seeking = [
  fact("seeking", {
    role: "seek",
    text: "想找一起做黑客松共创的队友",
    data: { title: "想找一起做黑客松共创的队友", status: "open" },
    audience: "event",
    eventId: SAMPLE_EVENT_ID,
    source: fromFile(2),
  }),
  fact("seeking", {
    role: "seek",
    text: "欢迎视频播客采访的邀约",
    data: { title: "欢迎视频播客采访的邀约", status: "open" },
    audience: "event",
    eventId: SAMPLE_EVENT_ID,
    source: fromFile(2),
  }),
];

/* --------------------------------- 生活与兴趣 --------------------------------- */
const interests = [
  [
    "K-Pop",
    "music",
    "韩语无障碍交流",
    "从小看韩剧韩综，K-Pop 如数家珍，乐意当你的首尔和济州岛导游！",
  ],
  [
    "摄影",
    "camera",
    "6 台相机在家待命",
    "胶片、单反、OSMO Pocket，最爱拍「人生四格」，扫街出片请叫上我。",
  ],
  [
    "旅行",
    "plane",
    "全球收集春夏秋冬",
    "最爱济州岛樱花、夏威夷的海、阿拉斯加极光，还差加拿大的枫叶。",
  ],
  ["美食", "food", "点评 & B 站美食区运营", "上海、洛杉矶、清迈、深圳都熟，来交换你的美食收藏夹！"],
].map(([title, icon, note, description]) =>
  fact("interests", {
    role: "interest",
    text: `兴趣：${title}，${description}`,
    data: { title, icon, note, description },
    source: fromFile(8),
  }),
);
const gallery = [
  ["kpop.jpg", "K-Pop 舞蹈合照", "K-Pop Dancer", "50% 100%"],
  ["brunch.jpg", "Amber 的美食照片", "Food Blogger", "50% 65%"],
  ["balloon.jpg", "热气球旅行照片", "Photographer", undefined],
  ["skydive.jpg", "高空跳伞照片", "Travel Vlogger", undefined],
].map(([file, alt, caption, position]) =>
  fact("gallery", {
    role: "interest",
    text: `照片：${caption}`,
    data: { image: img(`life/${file}`, alt!, position), caption },
    aiUse: ["build"],
    source: { kind: "photo", materialId: "b7d2e4f0-1c3a-4e5b-8f6d-9a0b1c2d3e4f" },
  }),
);

/* ----------------------------------- 版式 ----------------------------------- */
const blocks: Array<Partial<LayoutNode> & Pick<LayoutNode, "id" | "type">> = [
  { id: B(0), type: "cover", variant: "hero", factIds: [cover], props: { style: "grid" } },
  {
    id: B(1),
    type: "about",
    title: "关于我",
    subtitle: "About me",
    factIds: about,
    props: { portrait: img("portrait.png", "Amber 的肖像") },
  },
  {
    id: B(2),
    type: "links",
    title: "社媒平台",
    subtitle: "Happy to connect",
    variant: "previews",
    factIds: links,
  },
  {
    id: B(3),
    type: "experience",
    title: "工作经历",
    subtitle: "我能为你提供什么",
    variant: "timeline",
    factIds: [expNoumena, expBili, expMeituan, expTiktal, expCbs],
    props: { resourcesLabel: "核心资源" },
  },
  { id: B(4), type: "offers", title: "我能帮你什么", factIds: offers },
  { id: B(5), type: "projects", title: "合作案例", variant: "case", factIds: cases },
  { id: B(6), type: "experience", title: "高光时刻", variant: "cards", factIds: [expUsc] },
  { id: B(7), type: "featured", title: "核心项目", factIds: [featured] },
  { id: B(8), type: "projects", title: "加七的产品铺", variant: "product", factIds: products },
  { id: B(9), type: "collaboration", title: "具体合作方式", factIds: collaboration },
  { id: B(10), type: "seeking", title: "本场想找", factIds: seeking },
  {
    id: B(11),
    type: "contact",
    title: "联系我",
    subtitle: "Happy to connect",
    props: {
      headline: "想聊合作，直接找我",
      description: "AI 重构营销、内容生态、达人营销、个人品牌、出海与增长，都欢迎来聊。",
      topics: ["Coffee Chat", "播客录制", "展会合作", "公开演讲"],
      avatar: img("contact-art.png", "Amber 的卡通头像"),
    },
  },
  {
    id: B(12),
    type: "interests",
    title: "生活与兴趣",
    subtitle: "Off the clock",
    factIds: interests,
  },
  { id: B(13), type: "gallery", variant: "row", factIds: gallery },
];

export const AMBER_USER_ID = "5d0c6f2a-8b3e-4a71-9c55-1e2f3a4b5c6d";

export const amberProfile: ProfileDataInput = {
  schemaVersion: 2,
  owner: {
    handle: "amber-7k2q",
    displayName: "Amber / 加七",
    avatar: img("portrait.png", "Amber 的肖像"),
  },
  scope: "global",
  lens: "pro",
  layout: {
    template: "manual",
    theme: { name: "default", accent: "#5b3df5", cover: "grid" },
    blocks: blocks as LayoutNode[],
  },
  facts,
  meta: { draftVersion: 1, updatedAt: "2026-12-10T10:00:00+08:00" },
};
