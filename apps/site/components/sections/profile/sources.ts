import { Code2, FileText, Globe } from "lucide-react";

export const sources = [
  {
    id: "github",
    name: "GitHub",
    label: "从代码认识你",
    icon: Code2,
    title: "把想法写成代码的人",
    intro: "喜欢做小而完整的产品。能写前端，也愿意把 API 和部署一起接起来。",
    skills: ["React", "TypeScript", "Python"],
    project: "做过一个开源读书助手",
    detail: "从页面交互到检索接口，参与了完整开发。",
    collaboration: "先把接口跑通，再和设计同伴一起试用",
    evidence: "示例公开仓库 · 项目说明与技术栈",
  },
  {
    id: "resume",
    name: "个人简历",
    label: "经历也有故事",
    icon: FileText,
    title: "把复杂问题讲清楚的人",
    intro: "做过数据产品，也参加过黑客松。习惯先理解问题，再和队友一起做出能用的版本。",
    skills: ["数据分析", "产品设计", "快速原型"],
    project: "和朋友做过校园闲置地图",
    detail: "负责需求访谈、原型和最终作品演示。",
    collaboration: "访谈后画出原型，再和工程同伴核对可行性",
    evidence: "示例简历 · 项目经历与协作角色",
  },
  {
    id: "portfolio",
    name: "作品网站",
    label: "看见你的热爱",
    icon: Globe,
    title: "在细节里认真表达的人",
    intro: "在意一个产品用起来的感觉。喜欢有趣的界面，也喜欢把体验做得简单、顺手。",
    skills: ["交互设计", "Figma", "前端动效"],
    project: "设计过一款专注计时工具",
    detail: "从视觉语言到动效，让小工具多一点温度。",
    collaboration: "用小样解释动效，和开发者一起调整细节",
    evidence: "示例作品集 · 作品介绍与设计记录",
  },
] as const;

export type SourceId = (typeof sources)[number]["id"];
