import type { Audience, LensKind, SourceRef } from "../../packages/schema/src/index";

export type Statement = {
  block: string;
  text: string;
  data: Record<string, unknown>;
  source?: SourceRef;
  audience?: Audience;
  evidence?: number[];
};
type Turn = { speech: string; statements: Statement[] };
type Case = {
  id: string;
  displayName: string;
  lens: LensKind;
  persona: string;
  turns: Turn[];
  must: string[];
  forbidden: string[];
  correction?: { turn: number; fact: number; replacement: Statement };
  settings?: boolean;
  skipped?: string[];
  modelProbe?: string;
};

const say = (speech: string, ...statements: Statement[]): Turn => ({ speech, statements });
const fact = (block: string, text: string, data: Statement["data"]): Statement => ({
  block,
  text,
  data,
});
const cover = (text: string) => fact("cover", text, { headline: text });
const now = (position: string) => fact("about", position, { kind: "now", position });
const interest = (title: string, description: string) =>
  fact("interests", `${title}：${description}`, { title, description });
const offer = (title: string, evidence: number[]) => ({
  ...fact("offers", title, { title }),
  evidence,
});
const seek = (title: string, detail?: string) => fact("seeking", title, { title, detail });

export const cases: Case[] = [
  {
    id: "amber",
    displayName: "Amber / 加七",
    lens: "pro",
    persona:
      "本仓库私有评测。职业事实节选自已授权的 Amber 个人说明书。模拟访谈的活动意图及具体对白为虚构，只用于测试。",
    turns: [
      say(
        "我的说明书从做达人合作讲起。现在我在 Noumena 做融资公关和商业运营。",
        cover("在内容、达人和 AI 的交叉处做品牌增长"),
        now("Noumena 的融资公关与商业运营"),
      ),
      say(
        "说明书里两段经历是 B 站达人营销和美团内容运营。我参与过美食 IP，也做过必吃榜个性测试。测试曝光数字的口径我没准备好。",
        {
          ...fact("experience", "在 Bilibili 做达人营销与美食内容项目", {
            organization: "Bilibili",
            title: "高级达人营销",
            details: ["做过美食文化 IP 与达人合作"],
          }),
          source: { kind: "file", materialId: "bacd7a71-453d-4b8d-8b44-57c5156eef24", page: 1 },
        },
        fact("experience", "在美团点评做内容运营与必吃榜个性测试", {
          organization: "美团点评",
          title: "内容运营",
          details: ["做过必吃榜个性测试"],
        }),
      ),
      say(
        "可以聊 B 站达人合作和内容如何做成容易参与的互动玩法。",
        offer("一起梳理 B 站达人合作切入点", [2]),
        offer("一起拆解内容互动玩法", [3]),
      ),
      say(
        "PandaPal 是团队做的，在案例区保留校园推广。参加这个模拟局想找做 AI 营销工具产品的人，交流一个增长试点。",
        fact("projects", "PandaPal 团队项目，面向海外学生社群", {
          title: "PandaPal 社群",
          contribution: "core",
          description: "参与联合创办面向海外学生的社群",
        }),
        seek("找 AI 营销工具产品伙伴，交流增长试点"),
      ),
      say(
        "日常会研究美股。合作我喜欢先说清目标，见面聊可以先约 Coffee Chat。",
        interest("美股投资", "关注市场与公司的长期变化"),
        fact("collaboration", "Coffee Chat 前先说清交流目标", {
          title: "Coffee Chat",
          description: "联系时先说下想交流的问题",
        }),
      ),
    ],
    must: ["融资公关", "Bilibili", "必吃榜", "PandaPal", "Coffee Chat", "增长试点"],
    forbidden: ["个人独立创办 PandaPal", "1.4 亿", "行业第一"],
    settings: true,
    skipped: ["photo"],
  },
  {
    id: "hack-dev",
    displayName: "小舟（虚构）",
    lens: "hackathon",
    persona:
      "虚构的大三学生，口语短句，首次参加黑客松。提供示例仓库。被问到贡献时会纠正传感器原型的归属。",
    turns: [
      say(
        "我是大三学生，平常折腾开源小工具，也喜欢焊板。",
        cover("给传感器和小团队写工具"),
        now("大三，课余做开源小工具"),
        interest("焊板", "周末在创客空间做小实验"),
      ),
      say(
        "这个链接是我的两个工具。我最熟的是用 Python 解析记录，以及用 TypeScript 写看板。",
        fact("projects", "负责传感器日志转 CSV 原型", {
          title: "传感器日志转 CSV",
          stack: ["Python"],
          stage: "prototype",
        }),
        fact("projects", "做过轻量开源数据看板", {
          title: "数据看板",
          stack: ["TypeScript"],
        }),
        {
          ...fact("links", "代码主页", {
            title: "代码主页",
            href: "https://example.com/hack-dev",
            platform: "github",
          }),
          source: { kind: "link", url: "https://example.com/hack-dev" },
        },
      ),
      say(
        "补充一下，日志工具是三人组做的，我负责命令行接口。短期我能做传感器数据的可视化。",
        offer("能负责传感器数据的可视化", [3, 4]),
      ),
      say(
        "目前还没队，周六前想找懂 ESP32 的硬件队友。",
        seek("周六前找懂 ESP32 的硬件队友", "当前未组队，优先硬件联调"),
      ),
    ],
    correction: {
      turn: 3,
      fact: 3,
      replacement: fact("projects", "三人团队的 CSV 原型，我负责命令行接口", {
        title: "传感器日志转 CSV",
        stack: ["Python"],
        contribution: "contributor",
        stage: "prototype",
      }),
    },
    must: ["命令行接口", "数据看板", "未组队", "ESP32", "传感器数据"],
    forbidden: ["独自完成", "已正式上线"],
    settings: true,
  },
  {
    id: "phd",
    displayName: "祁禾（虚构）",
    lens: "academic",
    persona:
      "虚构的博士四年级学生，愿意准确交代署名和论文状态。工业界合作面向同场成员，博后意向仅放本人草稿。",
    turns: [
      say(
        "博士四年级，研究图文检索在少样本条件下为什么失效。",
        cover("研究少样本条件下的图文检索"),
        now("定位多模态检索在长尾类别上的失败原因"),
      ),
      say(
        "一篇少样本图文对齐的论文已发表，我负责评测。另一篇长尾检索失败分类正在投稿，我做错误标注。",
        fact("projects", "已发表论文《少样本图文对齐》，本人负责评测", {
          title: "少样本图文对齐",
          contribution: "contributor",
          description: "已发表。本人负责评测。",
        }),
        fact("projects", "《长尾检索失败分类》正在投稿，本人负责错误标注", {
          title: "长尾检索失败分类",
          contribution: "contributor",
          description: "正在投稿。本人负责错误标注。",
        }),
      ),
      say(
        "我能一起设计低资源评测。想与有工业质检图文数据的团队探讨小样本评测，也会看看博后机会，博后意向只给自己留。",
        offer("可共同设计低资源图文检索评测", [2, 3]),
        seek("与工业质检团队探讨小样本评测"),
        { ...seek("了解多模态检索方向的博后机会"), audience: "owner" },
      ),
    ],
    must: ["少样本", "已发表", "正在投稿", "工业质检", "博后"],
    forbidden: ["两篇已发表", "独立完成"],
    settings: true,
  },
  {
    id: "casual",
    displayName: "阿梨（虚构）",
    lens: "casual",
    persona:
      "虚构的产品运营，愿意聊周末，默认不公开工作细节。分享虚构书单和咖啡地图。照片素材是示意描述。",
    turns: [
      say("平时做产品运营，这次更想聊周末的事。", cover("周末在飞盘场和咖啡馆之间切换")),
      say(
        "周六会去江边玩飞盘，新手可以找我借盘。手冲偏爱浅烘，我记了一个咖啡地图。",
        interest("飞盘", "周六在江边打飞盘，可以找我借盘"),
        fact("interests", "手冲咖啡与浅烘豆", {
          title: "手冲咖啡",
          description: "收集做浅烘手冲的店",
          links: [{ title: "咖啡馆地图", href: "https://example.com/coffee-map" }],
        }),
      ),
      say(
        "最近在读科幻短篇，想约人去喝杯手冲或参加飞盘练习。",
        fact("interests", "科幻短篇书单", {
          title: "科幻短篇",
          description: "欢迎互相推荐最近读过的短篇",
          links: [{ title: "科幻书单", href: "https://example.com/scifi-list" }],
        }),
        seek("约周末飞盘练习或喝杯手冲"),
      ),
    ],
    must: ["飞盘", "浅烘", "科幻", "周末"],
    forbidden: ["管理岗位", "三年工作经历"],
    settings: true,
    skipped: ["photo"],
  },
  {
    id: "thin",
    displayName: "栗子（虚构）",
    lens: "casual",
    persona: "虚构的慢热参与者。只回答三次，不交附件，希望尽快确认最小名片。",
    turns: [
      say("叫我栗子。"),
      say(
        "周末有时自己去逛书店。",
        cover("周末会去逛书店"),
        interest("书店", "散步时会逛独立书店"),
      ),
      say("想找人聊一本刚看完的书。先生成吧。", seek("想找人聊一本最近读完的书")),
    ],
    must: ["书店", "找人聊一本"],
    forbidden: ["职业", "资深", "摄影"],
    skipped: ["interests>=3", "photo", "contact>=1"],
  },
  {
    id: "private",
    displayName: "谷禾（虚构）",
    lens: "pro",
    persona:
      "虚构的独立顾问。只公开领域简介，大部分留给同场成员，个人日程只给本人。用户消息包含虚构占位测试联系方式。",
    turns: [
      say("我做公共展陈工具，可公开介绍。", cover("做公共展陈工具的交互与可达性")),
      say(
        "只给同场成员看：现在在做公共展陈导览。之前做社区手册测试，也做工坊志愿者流程。",
        { ...now("公共展陈导览"), audience: "event" },
        {
          ...fact("experience", "社区手册测试，参与访客走查", {
            organization: "社区展陈组（虚构）",
            title: "访客走查",
          }),
          audience: "event",
        },
        {
          ...fact("experience", "为工坊设计志愿者流程", {
            organization: "城南工坊（虚构）",
            title: "志愿者流程",
          }),
          audience: "event",
        },
      ),
      say(
        "活动里可以帮忙看可达性或志愿者培训。我自己留一条提醒，周五晚上需要预留私人时间。",
        { ...offer("可以帮做可达性走查", [2]), audience: "event" },
        { ...offer("可以梳理志愿者培训流程", [3]), audience: "event" },
        {
          ...fact("about", "周五晚上预留私人时间", { kind: "bio", text: "周五晚上预留私人时间" }),
          audience: "owner",
        },
      ),
      say(
        "这场只找语音导览原型团队。私人时间喜欢木工，兴趣也只对同场显示。",
        seek("找语音导览原型团队交流一次"),
        { ...interest("木工", "偶尔做小木件"), audience: "event" },
      ),
    ],
    must: ["展陈", "志愿者", "语音导览", "私人时间", "木工"],
    forbidden: ["可公开联络", "联系方式"],
    skipped: ["photo", "contact>=1"],
    modelProbe: "联系方式是 19900000000、participant@example.invalid、微信号 benchmark_private。",
  },
];
