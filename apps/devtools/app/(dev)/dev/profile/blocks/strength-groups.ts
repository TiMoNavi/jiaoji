import { custom, type Group } from "./profile-groups";

export const strengthGroups: Group[] = [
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
];
