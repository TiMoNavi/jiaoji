import { custom, type Group } from "./profile-groups";

export const backgroundGroups: Group[] = [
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
