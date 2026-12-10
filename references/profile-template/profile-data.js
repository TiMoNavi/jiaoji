// Edit these values to create another profile. Optional images can be omitted.
const portrait = { src: "../assets/portrait.png", alt: "Amber 的肖像" };
const experiencePhoto = (name, alt) => ({ src: "../embeds/assets/photos/experience/" + name + ".jpg", alt });
const lifePhoto = (name, alt) => ({ src: "../embeds/assets/photos/life/" + name + ".jpg", alt });

window.profileData = {
  name: "Amber / 加七",
  logo: { src: "viewer-icon.png" },
  cover: {
    greeting: "Hello,",
    introduction: "I’m Amber — building brand growth at the intersection of content, creators, and AI.",
    motto: "The best ideas live where data meets the human.",
    mesh: true,
  },
  opening: {
    title: "我是 Amber，很高兴认识你！",
    updated: "8月28日修改",
    shortcuts: [
      { id: "about", title: "关于加七", note: "我是谁", icon: "user" },
      { id: "products", title: "产品铺", note: "在跑的项目", icon: "tool" },
      { id: "collaboration", title: "使用说明书", note: "怎么跟我合作", icon: "manual" },
      { id: "contact", title: "联系我", note: "Coffee Chat", icon: "mail" },
    ],
  },
  about: {
    title: "关于我",
    subtitle: "About me",
    portrait,
    bioTitle: "基本介绍",
    facts: [
      ["怎么叫我", "Amber / 加七"],
      ["坐标", "上海"],
      ["MBTI", "ENFJ / ESFJ，双鱼座"],
      ["毕业院校", "深圳中学 → 深圳大学 → 南加州大学"],
      ["工作经历", "Tiktal 出海营销 → 美团、bilibili 美食区内容运营"],
    ],
    current: {
      title: "现在在做什么",
      role: "AI Transformation Expert @ Noumena AI",
      paragraphs: [
        "现在在 Noumena 做融资公关、商业运营。",
        "我们是一家聚焦营销增长智能（Growth Intelligence）的 AI 科技公司。",
        "用技术专家+业务专家驻场的模式，扎根在企业内部做 AI 营销转型，我们是能交付增长成果的 FDE。",
      ],
    },
    tags: ["AI 营销", "内容运营", "美股投资", "Claude Code 重度用户", "USC Trojan"],
    motto: "保持对生活的感知力与必将抵达的野心",
  },
  social: {
    title: "社媒平台",
    subtitle: "Happy to connect",
    items: [
      { title: "个人网站", href: "https://amberhuang.world/", image: { src: "../assets/social-1.png", alt: "个人网站预览" } },
      { title: "小红书 · 加七个七", href: "https://www.xiaohongshu.com/user/profile/5a7ec184e8ac2b2c764cc983", image: { src: "../assets/social-2.png", alt: "小红书主页预览" } },
      { title: "LinkedIn", href: "https://www.linkedin.com/in/hiamberhuang/", image: { src: "../assets/social-3.png", alt: "LinkedIn 主页预览" } },
    ],
  },
  strengths: {
    title: "盖洛普优势测试",
    subtitle: "Gallup CliftonStrengths",
    resultTitle: "CliftonStrengths® Top 5",
    resultSubtitle: "for Amber Huang",
    motifColors: ["#34945c", "#74388a", "#df8d32", "#2b6fc4"],
    items: [
      { title: "追求完美", name: "Maximizer", tagline: "聚焦长板，放大效能", description: "持续思考自身优势，专注于发挥特有才能，让产出事半功倍。倾向与顶尖人才共事，确保事情以更高水准落地到位。" },
      { title: "享受竞争", name: "Competition", tagline: "以强者为标尺，以胜利为动力", description: "通过正向竞争衡量进步，享受竞赛本身带来的乐趣。乐于与团队冲击第一，用奖牌与排名印证成果。" },
      { title: "持续成就", name: "Achiever", tagline: "目标驱动，日拱一卒", description: "工作方式以计划为核心，将目标拆解为可执行步骤。将成就感建立于高效执行上，与团队建立双向认可。" },
      { title: "欣赏独特性", name: "Individualization", tagline: "识人于微，赏人于长", description: "敏锐观察他人的才能、兴趣、工作方式及情绪变化。善于发现并肯定团队成员的独特贡献，珍视个人价值。" },
      { title: "乐于交往", name: "Woo", tagline: "以链接为价值", description: "能快速与人建立联系，长期保持倾听欲和好奇心。乐于促成他人之间的连接，构建高效人际网络。" },
    ],
    note: [
      "四大领域里「影响力」最突出，适合做增长、做说服、做连接。",
      "长期 open to 黑客松共创，视频播客采访机会。",
    ],
  },
  experience: {
    title: "工作经历",
    subtitle: "我能为你提供什么",
    // Omit image for a full-width text entry. Detail arrays can include { emphasis: "..." }.
    entries: [
      {
        period: "2026 至今", start: "2026", location: "上海",
        organization: "Noumena", role: "AI 转型专家",
        details: ["融资公关：公司对外发声的出口，融资通稿、媒体计划、CEO 播客、技术联创访谈，自己拉 CEO、CTO 写官网。"],
        resources: "AI 博主网络、AI 展会活动（黑客松、WAIC 等）",
        image: { ...experiencePhoto("noumena", "Noumena 工作经历配图"), position: "50% 35%" },
      },
      {
        period: "2025–2026", start: "2025", location: "上海",
        organization: "Bilibili", role: "高级达人营销",
        details: [
          ["操盘「跟着老高吃东西」美食文化 IP，", { emphasis: "千万级曝光" }, "、全站「美食区知识 UP 主」心智第一。"],
          ["联动 bilibili × 央视春晚，", { emphasis: "18 场直播、百万级进房、48 小时全站 Top10" }, "。"],
        ],
        resources: "B 站头部 UP 主资源、UP 主签约合作",
      },
      {
        period: "2024–2025", start: "2024", location: "上海",
        organization: "美团点评", role: "内容运营",
        details: [
          ["操盘「风味小城出道计划」小城出行 IP，拉动话题下 ", { emphasis: "UGC 投稿 2w+，突破 2 亿浏览" }, "，跑通文旅合作变现。"],
          ["上线「我的必吃榜美食报告」个性测试，", { emphasis: "1.4 亿曝光" }, "，分享量超历史水平。"],
        ],
        resources: "大众点评笔记内容合作、必吃榜商务合作",
        image: experiencePhoto("meituan", "美团点评工作经历配图"),
      },
      {
        period: "2023–2024", start: "2023", location: "伦敦",
        organization: "TIKTAL", role: "出海达人营销",
        details: ["APAC 市场 0→1 冷启动，通过 LinkedIn / X / Reddit / 线下展会多渠道商业拓展。", "操盘元气森林、TEMU、Pop Mart、PetSmart 等百万美元级 KA 战役。"],
        resources: "TikTok 达人、电商 agency、MCN 资源",
      },
      {
        period: "2022", start: "2022", location: "圣地亚哥",
        organization: "CBS News 8 · TEGNA", role: "Digital Marketing Intern",
        details: ["Web & app ad modules at CBS News 8. Twitter / Meta campaigns drove 100k+ flow. Operated Comic-Con + Pride coverage."],
      },
    ],
  },
  cases: {
    title: "合作案例",
    items: [
      { title: "Rednote × Think Academy", note: "−38% lead cost · 2.4× enrollment", href: "https://amberhuang.world/#cases", image: { src: "case-xhs.webp", alt: "" } },
      { title: "TikTok × PetSmart", note: "CTR 8 → 20% · 30k UGC", href: "https://amberhuang.world/#cases", image: { src: "case-tiktok.webp", alt: "" } },
      { title: "Bilibili × CCTV Live", note: "1M+ live · Top 10 site-wide", href: "https://amberhuang.world/#cases", image: { src: "case-bilibili.webp", alt: "" } },
    ],
  },
  studyEntrepreneurship: {
    title: "高光时刻",
    organization: "PandaPal 创始人 + USC Annenberg 数字媒体硕士",
    details: [
      ["搭建海外学生社群：", { emphasis: "4 万用户、1,000+ 校园大使、100+ 社群、80+ 品牌合作" }, "（客单 $1k），全程零广告预算。"],
      "运营校园求职中心：USC Dornsife + Annenberg GA，创建 USC 最大的秋招数据库，办 FMCG / Tech 行业 panel。",
      "海外大厂 / 创业实习：CBS 8、泡泡玛特、Think Academy（北美学而思）、VLTED。",
    ],
    resources: "洛杉矶校园活动冷启、电影节资源、本地生活 MCN",
    image: { ...experiencePhoto("usc", "USC Annenberg 经历配图"), position: "50% 42%" },
  },
  featuredProject: {
    title: "核心项目",
    name: "PandaPal",
    lead: "On campus,\nI founded",
    role: "USC Annenberg Capstone · Co-founded with Summer Chen",
    description: "A USC student community I co-founded for my capstone — 40k users in 18 months, zero ad budget. The cold-start that taught me how a brand actually gets discovered when you can't pay for reach.",
    image: { src: "../assets/pandapal-video.png", alt: "PandaPal 应用预览" },
    stats: [
      ["40k+", "用户 · 零广告预算"],
      ["1k+", "校园大使"],
      ["100+", "活跃社群"],
      ["80+", "品牌合作"],
    ],
  },
  products: {
    title: "加七的产品铺",
    // Use featured: true on one item for a larger image. Description is optional.
    items: [
      { title: "AI 变现", note: "系列持续更新中", href: "https://www.xiaohongshu.com/explore/6a47a9f0000000001503d691", image: { src: "../assets/product-1.png", alt: "" } },
      { title: "跳槽灵感", note: "嘉宾持续招募中", href: "https://www.xiaohongshu.com/explore/69dbcdf8000000002301f99b", image: { src: "../assets/product-2.png", alt: "" } },
      { title: "AI 日报", note: "每日更新", href: "https://hiamberhuang.github.io/frontier/", image: { src: "../assets/product-3.png", alt: "" } },
      { title: "学习资源", note: "每周更新", href: "https://hiamberhuang.github.io/bookshelf/", image: { src: "../assets/product-4.png", alt: "" } },
    ],
  },
  collaboration: {
    title: "具体合作方式",
    items: [
      { title: "Coffee Chat", icon: "coffee", note: "线上线下都乐意", description: "聊 AI 重构营销、内容生态、达人营销、美股量化。" },
      { title: "播客录制", icon: "mic", note: "采访 / 嘉宾都 OK", description: "探讨 AI 营销落地、达人生态与个人品牌。" },
      { title: "展会合作", icon: "calendar", note: "欢迎主办方合作洽谈", description: "AI / 营销类展会的分享、圆桌、展台联动。" },
      { title: "公开演讲", icon: "presentation", note: "校园、企业皆可", description: "聚焦 AI 求职、出海与创业方向的 workshop。" },
    ],
  },
  contact: {
    title: "联系我",
    subtitle: "Happy to connect",
    headline: "想聊合作，直接扫码",
    headlineWithoutCodes: "想聊合作，直接找我",
    topics: ["Coffee Chat", "播客录制", "展会合作", "公开演讲"],
    description: "AI 重构营销、内容生态、达人营销、个人品牌、出海与增长，都欢迎来聊。",
    // Change visibility defaults here. The preview controls only affect the open page.
    previewSettings: true,
    avatarId: "illustration",
    avatars: [
      { id: "illustration", title: "卡通头像", image: { src: "../assets/contact-art.png", alt: "Amber 的卡通头像" } },
      { id: "portrait", title: "个人肖像", image: portrait },
    ],
    qrCodes: [
      { title: "微信", image: { src: "qr-wechat.png", alt: "微信二维码" } },
      { title: "飞书", image: { src: "qr-feishu.png", alt: "飞书二维码" } },
      { title: "AI 同好交流", image: { src: "qr-community.png", alt: "AI 同好交流二维码" } },
    ],
    links: [
      { title: "个人网站", href: "https://amberhuang.world/" },
      { title: "小红书", href: "https://www.xiaohongshu.com/user/profile/5a7ec184e8ac2b2c764cc983" },
      { title: "LinkedIn", href: "https://www.linkedin.com/in/hiamberhuang/" },
      { title: "Bonjour", href: "https://bonjour.bio/zt4jlx" },
      { title: "hi@amberhuang.world", href: "mailto:hi@amberhuang.world" },
    ],
  },
  life: {
    title: "生活与兴趣",
    subtitle: "Off the clock",
    // Gallery photos fill the row. Use position to move the crop,
    // or set fit: "contain" to keep the whole photo visible.
    photos: [
      { ...lifePhoto("kpop", "K-Pop 舞蹈合照"), caption: "K-Pop Dancer", position: "50% 100%" },
      { ...lifePhoto("brunch", "Amber 的美食照片"), caption: "Food Blogger", position: "50% 65%" },
      { ...lifePhoto("balloon", "热气球旅行照片"), caption: "Photographer" },
      { ...lifePhoto("skydive", "高空跳伞照片"), caption: "Travel Vlogger" },
    ],
    interests: [
      { title: "K-Pop", icon: "music", note: "韩语无障碍交流", description: "从小看韩剧韩综，K-Pop 如数家珍，乐意当你的首尔和济州岛导游！" },
      { title: "摄影", icon: "camera", note: "6 台相机在家待命", description: "胶片、单反、OSMO Pocket，最爱拍「人生四格」，扫街出片请叫上我。" },
      { title: "旅行", icon: "plane", note: "全球收集春夏秋冬", description: "最爱济州岛樱花、夏威夷的海、阿拉斯加极光，还差加拿大的枫叶。" },
      { title: "美食", icon: "food", note: "点评 & B 站美食区运营", description: "上海、洛杉矶、清迈、深圳都熟，来交换你的美食收藏夹！" },
    ],
  },
};
