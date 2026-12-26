import type { Metadata } from "next";
import { MEDIA_SAMPLES, SAMPLE_CHANNELS, SectionPreview, sampleProfile } from "@jiaoji/blocks";
import { ProfileData, type Fact, type ProfileDataInput } from "@jiaoji/schema";
import "@jiaoji/motion/styles.css";
import "@jiaoji/blocks/styles.css";
import "@jiaoji/blocks/amber.css";
import { SAMPLES } from "../samples";
import "./blocks.css";

export const metadata: Metadata = { title: "积木总览 · 交集（开发）" };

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
const withoutCover = (p: ProfileData): ProfileData => ({
  ...p,
  layout: { ...p.layout, blocks: p.layout.blocks.filter((b) => b.type !== "cover") },
});

type Entry = { label: string; note?: string; profile: ProfileData; channels?: boolean };
const custom = (
  title: string,
  type: string,
  variant: string | undefined,
  seeds: Parameters<typeof sampleProfile>[3],
) =>
  withoutCover(ProfileData.parse(sampleProfile(title, type, variant, seeds) as ProfileDataInput));
/** 样例里的封面不是要看的积木，去掉 */

type Group = { id: string; title: string; summary: string; entries: Entry[] };

const GROUPS: Group[] = [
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
  {
    id: "stats",
    title: "数据卡 stats（P2）",
    summary: "一排大数字 + 说明 + 口径，数字之间细线分隔。每个数字必须带口径。",
    entries: [
      {
        label: "strip · 4 个数字",
        profile: custom("数字说话", "stats", "strip", [
          {
            block: "stats",
            role: "evidence",
            text: "用户 4 万",
            data: { value: "40k+", label: "社群用户", basis: "18 个月累计，零广告预算" },
          },
          {
            block: "stats",
            role: "evidence",
            text: "校园大使 1000",
            data: { value: "1k+", label: "校园大使", basis: "2024–2025 学年" },
          },
          {
            block: "stats",
            role: "evidence",
            text: "社群 100",
            data: { value: "100+", label: "活跃社群", basis: "截至 2025 年 6 月" },
          },
          {
            block: "stats",
            role: "evidence",
            text: "合作 80",
            data: { value: "80+", label: "品牌合作", basis: "含续约" },
          },
        ]),
      },
      {
        label: "strip · 2 个数字",
        profile: custom("数字说话", "stats", "strip", [
          {
            block: "stats",
            role: "evidence",
            text: "帧率 11",
            data: { value: "3 → 11", label: "检测帧率（fps）", basis: "ESP32-S3，同一测试集" },
          },
          {
            block: "stats",
            role: "evidence",
            text: "体积 −38%",
            data: { value: "−38%", label: "模型体积", basis: "INT8 量化前后对比" },
          },
        ]),
      },
    ],
  },
  {
    id: "strengths",
    title: "我擅长的事 strengths（P2）",
    summary:
      "词块拼图：3–5 个能力词，第一个最大。每组最多 5 个词（schema 的 maxFacts 在写入时就拒绝第 6 个），不足 3 个退成标签行。",
    entries: [
      {
        label: "cloud · 5 个词",
        profile: custom("我擅长的事", "strengths", "cloud", [
          { block: "strengths", role: "evidence", text: "用户研究", data: { word: "用户研究" } },
          { block: "strengths", role: "evidence", text: "产品策略", data: { word: "产品策略" } },
          { block: "strengths", role: "evidence", text: "问题拆解", data: { word: "问题拆解" } },
          { block: "strengths", role: "evidence", text: "团队协作", data: { word: "团队协作" } },
          { block: "strengths", role: "evidence", text: "原型验证", data: { word: "原型验证" } },
        ]),
      },
      {
        label: "cloud · 4 个词",
        profile: custom("我擅长的事", "strengths", "cloud", [
          { block: "strengths", role: "evidence", text: "系统架构", data: { word: "系统架构" } },
          { block: "strengths", role: "evidence", text: "性能优化", data: { word: "性能优化" } },
          { block: "strengths", role: "evidence", text: "全栈开发", data: { word: "全栈开发" } },
          { block: "strengths", role: "evidence", text: "开源协作", data: { word: "开源协作" } },
        ]),
      },
      {
        label: "cloud · 3 个词",
        profile: custom("我擅长的事", "strengths", "cloud", [
          { block: "strengths", role: "evidence", text: "交互设计", data: { word: "交互设计" } },
          { block: "strengths", role: "evidence", text: "体验研究", data: { word: "体验研究" } },
          { block: "strengths", role: "evidence", text: "设计系统", data: { word: "设计系统" } },
        ]),
      },
      {
        label: "不足 3 个 · 自动退成标签",
        profile: custom("我擅长的事", "strengths", "cloud", [
          { block: "strengths", role: "evidence", text: "硬件调试", data: { word: "硬件调试" } },
          { block: "strengths", role: "evidence", text: "边缘部署", data: { word: "边缘部署" } },
        ]),
      },
    ],
  },
  {
    id: "traits",
    title: "我的特点 traits（P2）",
    summary:
      "和 strengths 同一种词块，写本人自己的说法；两组的词不重复（composition 规则 dup-text 会提示）。",
    entries: [
      {
        label: "cloud · 4 个词",
        profile: custom("我的特点", "traits", "cloud", [
          { block: "traits", role: "style", text: "愿意倾听", data: { word: "愿意倾听" } },
          { block: "traits", role: "style", text: "好奇心强", data: { word: "好奇心强" } },
          { block: "traits", role: "style", text: "喜欢动手", data: { word: "喜欢动手" } },
          { block: "traits", role: "style", text: "慢热但真诚", data: { word: "慢热但真诚" } },
        ]),
      },
    ],
  },
  {
    id: "ask_me",
    title: "可以问我 ask_me（P2）",
    summary: "3–5 个可以直接开口的问题，适合线下破冰。",
    entries: [
      {
        label: "list · 列表",
        profile: custom("可以问我", "ask_me", "list", [
          {
            block: "ask_me",
            role: "interest",
            text: "量化",
            data: {
              question: "怎么把检测模型塞进只有 512KB 内存的单片机？",
              hint: "剪枝、INT8、内存复用，踩过的坑可以聊一晚上",
            },
          },
          {
            block: "ask_me",
            role: "interest",
            text: "骑行",
            data: { question: "环湖骑行路线怎么排补给点？" },
          },
          {
            block: "ask_me",
            role: "interest",
            text: "黑胶",
            data: { question: "入门黑胶，第一张该买什么？", hint: "预算 200 元以内的推荐" },
          },
        ]),
      },
      {
        label: "cloud · 词块（每条带短名）",
        profile: custom("可以问我", "ask_me", "cloud", [
          {
            block: "ask_me",
            role: "interest",
            text: "量化",
            data: { question: "怎么把检测模型塞进只有 512KB 内存的单片机？", topic: "模型量化" },
          },
          {
            block: "ask_me",
            role: "interest",
            text: "骑行",
            data: { question: "环湖骑行路线怎么排补给点？", topic: "环湖骑行" },
          },
          {
            block: "ask_me",
            role: "interest",
            text: "黑胶",
            data: { question: "入门黑胶，第一张该买什么？", topic: "入门黑胶" },
          },
          {
            block: "ask_me",
            role: "interest",
            text: "周末项目",
            data: { question: "周末项目怎么坚持做完？", topic: "周末项目" },
          },
        ]),
      },
      {
        label: "cards · 两列",
        profile: custom("可以问我", "ask_me", "cards", [
          {
            block: "ask_me",
            role: "interest",
            text: "a",
            data: { question: "做硬件黑客松，一周怎么分工？" },
          },
          {
            block: "ask_me",
            role: "interest",
            text: "b",
            data: { question: "第一次做 PCB 要避开哪些坑？" },
          },
          {
            block: "ask_me",
            role: "interest",
            text: "c",
            data: { question: "怎么向不懂技术的人讲清楚量化？" },
          },
          {
            block: "ask_me",
            role: "interest",
            text: "d",
            data: { question: "周末项目怎么坚持做完？" },
          },
        ]),
      },
    ],
  },
  {
    id: "stack",
    title: "技能与工具 stack（P2）",
    summary: "按类别分组，每组一排标签；有熟练度时标签后带三档小圆点（在学 / 在用 / 擅长）。",
    entries: [
      {
        label: "chips · 带熟练度",
        profile: custom("技能与工具", "stack", "chips", [
          {
            block: "stack",
            role: "offer",
            text: "语言",
            data: {
              group: "语言",
              items: [
                { name: "C/C++", level: "strong" },
                { name: "Python", level: "working" },
                { name: "Rust", level: "learning" },
              ],
            },
          },
          {
            block: "stack",
            role: "offer",
            text: "硬件",
            data: {
              group: "硬件",
              items: [
                { name: "ESP32", level: "strong" },
                { name: "PCB 设计", level: "working" },
                { name: "STM32" },
              ],
            },
          },
          {
            block: "stack",
            role: "offer",
            text: "工具",
            data: { group: "工具", items: [{ name: "KiCad" }, { name: "Figma" }, { name: "Git" }] },
          },
        ]),
      },
    ],
  },
  {
    id: "education",
    title: "教育经历 education（P2）",
    summary: "沿用工作经历的时间线：学校、专业 · 学位、时间。",
    entries: [
      {
        label: "timeline",
        profile: custom("", "education", "timeline", [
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
              details: ["毕业设计：低功耗视觉检测"],
            },
          },
          {
            block: "education",
            role: "evidence",
            text: "某高中",
            data: { school: "某高中", period: "2018 – 2021", start: "2018" },
          },
        ]),
      },
    ],
  },
  {
    id: "awards",
    title: "奖项与证书 awards（P2）",
    summary: "获奖和证书，标题 + 类别·颁发方·时间；参赛不算奖项。",
    entries: [
      {
        label: "list",
        profile: custom("", "awards", "list", [
          {
            block: "awards",
            role: "evidence",
            text: "省赛一等奖",
            data: {
              title: "嵌入式设计大赛 一等奖",
              kind: "award",
              issuer: "某省教育厅",
              date: "2024",
            },
          },
          {
            block: "awards",
            role: "evidence",
            text: "证书",
            data: { title: "软件设计师", kind: "certificate", issuer: "某考试中心", date: "2023" },
          },
        ]),
      },
    ],
  },
  {
    id: "languages",
    title: "语言 languages（P2）",
    summary: "会的语言和本人写的水平。",
    entries: [
      {
        label: "list",
        profile: custom("", "languages", "list", [
          {
            block: "languages",
            role: "identity",
            text: "中文",
            data: { language: "中文", level: "母语" },
          },
          {
            block: "languages",
            role: "identity",
            text: "英语",
            data: { language: "英语", level: "工作可用", note: "能读论文、做英文演示" },
          },
        ]),
      },
    ],
  },
  {
    id: "publications",
    title: "论文 publications（P2）",
    summary: "题目可点（有链接时），副题写刊物·年份·作者位次。",
    entries: [
      {
        label: "list",
        profile: custom("", "publications", "list", [
          {
            block: "publications",
            role: "evidence",
            text: "论文",
            data: {
              title: "面向微控制器的轻量目标检测",
              venue: "某学术会议",
              year: "2025",
              authorship: "第二作者",
              href: "https://example.com/paper",
            },
          },
        ]),
      },
    ],
  },
  {
    id: "talks",
    title: "演讲与采访 talks（P2）",
    summary: "演讲、播客、采访。",
    entries: [
      {
        label: "list",
        profile: custom("", "talks", "list", [
          {
            block: "talks",
            role: "evidence",
            text: "分享",
            data: {
              title: "从想法到首版",
              kind: "talk",
              event: "某开发者大会",
              date: "2025-10",
              href: "https://example.com/talk",
            },
          },
          {
            block: "talks",
            role: "evidence",
            text: "播客",
            data: { title: "做硬件的第一年", kind: "podcast", event: "某播客" },
          },
        ]),
      },
    ],
  },
  {
    id: "repos",
    title: "开源仓库 repos（P2）",
    summary: "仓库名可点，副题写主要语言，说明里写本人的贡献。",
    entries: [
      {
        label: "list",
        profile: custom("", "repos", "list", [
          {
            block: "repos",
            role: "evidence",
            text: "仓库",
            data: {
              name: "tinydet",
              description: "微控制器上的目标检测",
              language: "C++",
              contribution: "量化与部署",
              href: "https://example.com/tinydet",
            },
          },
        ]),
      },
    ],
  },
  {
    id: "bookshelf",
    title: "书影音 bookshelf（P2）",
    summary: "具体条目加一句为什么。",
    entries: [
      {
        label: "list",
        profile: custom("", "bookshelf", "list", [
          {
            block: "bookshelf",
            role: "interest",
            text: "书",
            data: {
              title: "设计心理学",
              kind: "book",
              by: "唐纳德·诺曼",
              note: "改变了我看按钮的方式",
            },
          },
          {
            block: "bookshelf",
            role: "interest",
            text: "电影",
            data: { title: "想见你", kind: "film" },
          },
        ]),
      },
    ],
  },
  {
    id: "places",
    title: "地点 places（P2）",
    summary: "居住或常去的地点。",
    entries: [
      {
        label: "list",
        profile: custom("", "places", "list", [
          {
            block: "places",
            role: "interest",
            text: "上海",
            data: { name: "上海", note: "住了三年，最爱的是梧桐区" },
          },
          {
            block: "places",
            role: "interest",
            text: "大理",
            data: { name: "大理", note: "每年冬天去工作一个月" },
          },
        ]),
      },
    ],
  },
  {
    id: "quote",
    title: "引言 quote（P2）",
    summary: "本人喜欢的一句话，可注明出处。没有栏目标题。",
    entries: [
      {
        label: "pull · 居中大字",
        profile: custom("", "quote", "pull", [
          {
            block: "quote",
            role: "style",
            text: "引言",
            data: { text: "先跑起来，再说漂亮。", by: "周远", source: "毕设笔记" },
          },
        ]),
      },
      {
        label: "plain · 左侧细线",
        profile: custom("", "quote", "plain", [
          {
            block: "quote",
            role: "style",
            text: "引言",
            data: { text: "做硬件的人要对时间诚实：它总比你以为的慢。" },
          },
        ]),
      },
    ],
  },
  {
    id: "text",
    title: "文本 text",
    summary: "Markdown 子集（不解析 HTML，链接只放行 http(s)）。",
    entries: [
      {
        label: "plain · 正文",
        profile: custom("补充说明", "text", "plain", [
          {
            block: "text",
            role: "none",
            text: "说明",
            data: {
              markdown:
                "我主要做**嵌入式视觉**，周末会做点小东西。\n\n- 擅长：模型量化、板级调试\n- 想学：硬件结构设计\n\n作品集见 [这里](https://example.com)。",
            },
          },
        ]),
      },
      {
        label: "callout · 强调框",
        profile: custom("补充说明", "text", "callout", [
          {
            block: "text",
            role: "none",
            text: "说明",
            data: { markdown: "**合作前先说**：我周末才有时间，平日晚上 9 点后回复。" },
          },
        ]),
      },
    ],
  },
];

export default function BlockCatalog() {
  return (
    <div className="bc-shell">
      <nav className="bc-nav" aria-label="积木目录">
        <p className="bc-nav-title">积木总览</p>
        {GROUPS.map((g) => (
          <a key={g.id} href={`#${g.id}`}>
            {g.title}
          </a>
        ))}
        <a href="/dev/profile">← 样例列表</a>
      </nav>
      <main className="bc-main">
        <header className="bc-intro">
          <h1>积木总览</h1>
          <p>
            每种积木、每个变体、有图 / 没图各一份，来自 Amber
            样例和“照片情况”样例（没有照片的位置是占位插画）。共 {GROUPS.length} 种积木，
            {GROUPS.reduce((n, g) => n + g.entries.length, 0)} 个版本。
          </p>
        </header>
        {GROUPS.map((g) => (
          <section key={g.id} id={g.id} className="bc-group">
            <h2>{g.title}</h2>
            <p className="bc-summary">{g.summary}</p>
            {g.entries.map((e) => (
              <figure key={e.label} className="bc-entry">
                <figcaption>
                  <b>{e.label}</b>
                  {e.note ? <span>{e.note}</span> : null}
                </figcaption>
                <div className="bc-frame">
                  <SectionPreview
                    profile={e.profile}
                    channels={e.channels ? SAMPLE_CHANNELS : []}
                  />
                </div>
              </figure>
            ))}
          </section>
        ))}
      </main>
    </div>
  );
}
