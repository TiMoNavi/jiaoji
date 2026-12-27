import { tokenize } from "../recall";

// 只当检索线索。单有这些通用词，不能说明有人能完成具体任务。
const genericWords = [
  "工作坊",
  "工程师",
  "可以",
  "能做",
  "做过",
  "工作",
  "负责",
  "帮忙",
  "完成",
  "方法",
  "方案",
  "设备",
  "需要",
  "希望",
  "提供",
  "有人",
  "一下",
  "想要",
  "设计",
  "技术",
  "经历",
  "学习",
  "老师",
  "同学",
  "求助",
  "伙伴",
  "经验",
  "入门",
  "制作",
  "安排",
  "项目",
  "活动",
  "现场",
  "参加",
  "寻找",
  "支持",
  "时间",
  "资源",
  "培训",
  "开发",
  "调试",
  "申报",
  "申请",
  "工具",
  "服务",
  "脚本",
  "样本",
  "记录",
  "方面",
  "讲解",
  "志愿",
  "验证",
  "自己",
  "一个",
  "人才",
  "确认",
  "上午",
  "下午",
  "早上",
  "晚上",
  "有空",
  "愿意",
  "可用",
  "想找",
  "想学",
  "只会",
  "专业",
  "游戏",
  "有过",
  "缺少",
  "优化",
  "可借",
  "出借",
  "教练",
  "导师",
  "师傅",
  "帮我",
  "同好",
  "玩伴",
  "搭子",
  "能力",
  "共同",
  "一起",
  "喜欢",
  "兴趣",
  "每周",
  "周末",
  "带过",
  "问题",
  "帮手",
  "直接",
  "找到",
  "了解",
  "合适",
  "熟悉",
  "岗位",
  "协助",
  "现在",
  "介绍",
  "讲师",
  "来过",
  "使用",
  "能用",
  "已有",
  "做了",
  "实现",
  "擅长",
  "到了",
  "课程",
  "领域",
  "内容",
  "展示",
  "本周",
  "今天",
  "明天",
  "指导",
  "关于",
  "主持",
  "还有",
  "帮你",
  "有谁",
  "练习",
  "参与",
  "周围",
  "每个",
];
const filler = new RegExp(genericWords.join("|"), "gu");

/** 按短语合并同义表达。独立的歧义词不扩展，英文词保持完整。 */
function phrases(text: string) {
  const normalized = text.normalize("NFKC").toLowerCase();
  const disambiguated = /漫威|电影|宇宙|影院|marvel/iu.test(normalized)
    ? normalized.replace(/\bmcu\b/gu, "漫威宇宙")
    : normalized.replace(/\bmcu\b/gu, "单片机");
  return disambiguated
    .replace(/微控制器/gu, "单片机")
    .replace(/断网|脱机/gu, "离线")
    .replace(/配音稿|讲解稿|讲解词|解说词|台词/gu, "讲稿")
    .replace(/剪短|剪片|剪视频/gu, "剪辑")
    .replace(/图表|绘图/gu, "制图")
    .replace(/转录|听写稿/gu, "转写")
    .replace(/同声传译/gu, "同传")
    .replace(/版式/gu, "排版")
    .replace(/暖场/gu, "热身")
    .replace(/收音|采音/gu, "录音")
    .replace(/星期|礼拜/gu, "周");
}

export function topics(text: string): ReadonlySet<string> {
  // 先分隔通用词，避免“前端开发”和“后端开发”只凭跨词的“端开”命中。
  const terms = phrases(text)
    .replace(filler, " ")
    .replace(/周[一二三四五六日天]/gu, " ");
  return new Set(tokenize(terms).filter((word) => !/^\d+$/u.test(word)));
}

export function relevance(first: ReadonlySet<string>, second: ReadonlySet<string>) {
  let overlap = 0;
  for (const word of first) if (second.has(word)) overlap++;
  return overlap;
}

export const seeksCompany = (text: string) =>
  /同好|玩伴|玩友|搭子|球友|兴趣相同|爱好相同|志同道合|一起(?:玩|去|打|跑|聊|练)/u.test(text) &&
  !/教练|教我|教学|讲师|授课|导师|师傅|培训|借用|出借|采购|设备|招聘/u.test(text);
