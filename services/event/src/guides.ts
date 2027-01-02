import type { EventPhase, EventTemplateId as TemplateId, PhaseGuide } from "@jiaoji/schema";

type Action = PhaseGuide["button"];
type Link = [label: string, target: Action["target"]];
type Slot = PhaseGuide["focus"][number];

function action([label, target]: Link): Action {
  return { label, target };
}

function guide(
  headline: string,
  first: Link,
  second: Link,
  third: Link,
  button: Link,
  focus: Slot,
  via: PhaseGuide["via"] = "discover",
): PhaseGuide {
  return {
    headline,
    steps: [action(first), action(second), action(third)],
    button: action(button),
    focus: [focus],
    via,
  };
}

// 只提供文案和入口。阶段顺序与找人目标沿用 defaults.ts 的 phases，
// 是否开放、本人进度和剩余时间由活动页按当次记录判断。
const guides: Partial<Record<`${TemplateId}/${string}`, PhaseGuide>> = {
  "hackathon/signup": guide(
    "先把你的画像做好",
    ["核对报名信息", "registration"],
    ["交资料、聊几轮、传照片", "profile"],
    ["发布画像后，认识同方向的伙伴", "recommend"],
    ["去做画像", "profile"],
    "schedule",
  ),
  "hackathon/team": guide(
    "找到你的队友",
    ["到场签到", "checkin"],
    ["加入或创建一支队伍", "team"],
    ["和队友定下方向", "team"],
    ["去组队", "team"],
    "team",
    "team",
  ),
  "hackathon/build": guide(
    "做出能演示的原型",
    ["确认队伍和分工", "team"],
    ["做出能演示的原型", "board"],
    ["核对截止时间，提交作品", "board"],
    ["提交作品", "board"],
    "board",
    "talk",
  ),
  "hackathon/demo": guide(
    "看路演，为喜欢的作品投票",
    ["核对作品提交情况", "board"],
    ["为喜欢的作品投票", "contest"],
    ["公布后查看投票结果", "contest"],
    ["去投票", "contest"],
    "contest",
  ),
  "hackathon/after": guide(
    "留住这次认识的人",
    ["回看作品", "board"],
    ["回应想认识你的人", "inbox"],
    ["在已连接记录里填写见面反馈", "connections"],
    ["处理请求", "inbox"],
    "plaza",
  ),

  "academy/pre": guide(
    "做一份新生画像",
    ["核对报到信息", "registration"],
    ["介绍一件自己做过的事", "profile"],
    ["发布画像后认识同学", "recommend"],
    ["去做画像", "profile"],
    "schedule",
  ),
  "academy/checkin": guide(
    "到校签到，领好材料",
    ["核对上课地点", "schedule"],
    ["到现场签到", "checkin"],
    ["查看材料领取说明", "materials"],
    ["去签到", "checkin"],
    "checkin",
  ),
  "academy/during": guide(
    "跟着老师完成课堂练习",
    ["查看所需材料", "materials"],
    ["按课堂安排完成练习", "schedule"],
    ["看看如何展示成果", "schedule"],
    ["看课堂安排", "schedule"],
    "schedule",
    "talk",
  ),
  "academy/wrap": guide(
    "看展示，核对到场记录",
    ["查看课堂展示安排", "schedule"],
    ["核对本人的签到记录", "checkin"],
    ["有遗漏请找老师核实", "checkin"],
    ["查签到记录", "checkin"],
    "checkin",
  ),
  "academy/after": guide(
    "给老师留个反馈",
    ["回看课程", "schedule"],
    ["说说喜欢的部分", "feedback"],
    ["提交本次反馈", "feedback"],
    ["填写反馈", "feedback"],
    "schedule",
  ),

  "academic/pre": guide(
    "做一份参会画像",
    ["确认参会信息", "registration"],
    ["补上研究方向与经历", "profile"],
    ["发布画像后认识同行", "recommend"],
    ["去做画像", "profile"],
    "schedule",
  ),
  "academic/checkin": guide(
    "选好要听的场次",
    ["查看分会场安排", "schedule"],
    ["收藏感兴趣的报告", "schedule"],
    ["到所选场次签到", "checkin"],
    ["选场次", "schedule"],
    "schedule",
  ),
  "academic/session": guide(
    "收藏感兴趣的报告，查看讲者资料",
    ["确认所在分会场", "schedule"],
    ["打开报告详情并收藏", "schedule"],
    ["看公开资料，记下想讨论的问题", "materials"],
    ["查看报告", "schedule"],
    "schedule",
  ),
  "academic/break": guide(
    "约一位同行交流",
    ["挑一个感兴趣的话题", "schedule"],
    ["查看交流地点", "schedule"],
    ["双方愿意再交换联系方式", "inbox"],
    ["看交流地点", "schedule"],
    "schedule",
    "talk",
  ),
  "academic/after": guide(
    "带走收藏的会后资料",
    ["回看收藏的报告", "schedule"],
    ["打开讲者授权的资料", "materials"],
    ["给组织者留个反馈", "feedback"],
    ["看会后资料", "schedule"],
    "schedule",
  ),

  "forum/pre": guide(
    "准备一份交流画像",
    ["核对入场信息", "registration"],
    ["写清能分享的经验", "profile"],
    ["发布画像后认识同行", "recommend"],
    ["去做画像", "profile"],
    "schedule",
  ),
  "forum/talk": guide(
    "挑一场演讲，记下问题",
    ["到场签到", "checkin"],
    ["对照议程听分享", "schedule"],
    ["记下感兴趣的案例", "schedule"],
    ["查看演讲", "schedule"],
    "schedule",
  ),
  "forum/panel": guide(
    "带着问题参加圆桌",
    ["选定主题", "schedule"],
    ["找到对应桌号", "schedule"],
    ["围绕议题交流一个实际难题", "plaza"],
    ["找圆桌", "schedule"],
    "schedule",
    "talk",
  ),
  "forum/expo": guide(
    "找到感兴趣的展位",
    ["查看展区开放安排", "schedule"],
    ["按展位图找到展台", "plaza"],
    ["根据展示内容和参展方交流", "plaza"],
    ["看展位图", "plaza"],
    "plaza",
  ),
  "forum/after": guide(
    "带走公开的案例资料",
    ["回看演讲", "schedule"],
    ["打开公开的案例汇总", "plaza"],
    ["在已连接记录里填写见面反馈", "connections"],
    ["查看案例", "plaza"],
    "plaza",
  ),

  "casual/checkin": guide(
    "用画像说说你的兴趣",
    ["确认参加信息", "registration"],
    ["聊聊喜欢的玩法", "profile"],
    ["发布画像后找同好", "recommend"],
    ["去做画像", "profile"],
    "plaza",
  ),
  "casual/icebreak": guide(
    "和身边的新朋友打个招呼",
    ["到场签到", "checkin"],
    ["和新朋友互相介绍", "icebreaker"],
    ["轮流答题，找个共同点", "icebreaker"],
    ["玩破冰问答", "icebreaker"],
    "checkin",
  ),
  "casual/group": guide(
    "和搭档一起完成打卡",
    ["查看本场任务", "tasks"],
    ["和搭档一起挑战", "tasks"],
    ["按任务要求确认打卡", "tasks"],
    ["去打卡", "tasks"],
    "tasks",
    "talk",
  ),
  "casual/free": guide(
    "看看大家的分享，查看抽奖资格",
    ["核对打卡记录", "tasks"],
    ["看看大家分享的现场照片", "plaza"],
    ["查看抽奖资格和结果", "lottery"],
    ["看抽奖资格", "lottery"],
    "lottery",
  ),
  "casual/after": guide(
    "去相册回看大家的精彩瞬间",
    ["查看抽奖结果", "lottery"],
    ["浏览活动相册", "album"],
    ["打开喜欢的照片，给原帖点赞", "album"],
    ["打开相册", "album"],
    "plaza",
  ),

  "custom/pre": guide(
    "用画像介绍自己",
    ["核对报名信息", "registration"],
    ["写下感兴趣的话题", "profile"],
    ["发布画像后认识同好", "recommend"],
    ["去做画像", "profile"],
    "plaza",
  ),
  "custom/checkin": guide(
    "确认集合地点，和伙伴会合",
    ["核对活动地点", "info"],
    ["查看广场上的集合说明", "plaza"],
    ["按说明和大家会合", "plaza"],
    ["看集合点", "plaza"],
    "plaza",
  ),
  "custom/during": guide(
    "跟着活动安排，记下新发现",
    ["查看广场上的活动安排", "plaza"],
    ["核对接下来的环节", "info"],
    ["记下想和大家聊的发现", "plaza"],
    ["查看活动安排", "plaza"],
    "plaza",
    "talk",
  ),
  "custom/wrap": guide(
    "分享今天的观察",
    ["选一处发现", "plaza"],
    ["写下自己的观察", "plaza"],
    ["预览后发给同行伙伴", "plaza"],
    ["分享观察", "plaza"],
    "plaza",
  ),
  "custom/after": guide(
    "回顾这次活动，看看大家的发现",
    ["翻看活动记录", "plaza"],
    ["对照大家的发现", "plaza"],
    ["整理自己的活动笔记", "plaza"],
    ["看活动回顾", "plaza"],
    "plaza",
  ),
};

export function phaseGuide(templateId: TemplateId, phaseId: string): PhaseGuide {
  const source = guides[`${templateId}/${phaseId}`];
  if (!source) throw new Error("没有找到该模板的阶段指引");
  return structuredClone(source);
}

// 默认指引也会存进活动档案，只替换仍匹配旧文案和目标的步骤。
function reviewGuide(template: TemplateId, phase: EventPhase): EventPhase {
  if (!phase.guide) return phase;
  const [first, second, third] = phase.guide.steps;
  const old =
    (template === "hackathon" &&
      third.target === "feedback" &&
      third.label === "说说哪些交流对你有用") ||
    (template === "forum" && third.target === "feedback" && third.label === "说说交流是否有用") ||
    (template === "casual" && third.target === "album" && third.label === "给喜欢的照片点赞");
  if (!old) return phase;
  const latest = phaseGuide(template, phase.id).steps[2];
  return { ...phase, guide: { ...phase.guide, steps: [first, second, latest] } };
}

export function currentGuides(template: TemplateId, phases: EventPhase[]) {
  return phases.map((phase) => {
    if (phase.id === "after") return reviewGuide(template, phase);
    if (template !== "casual") return phase;
    if (phase.id !== "icebreak" || phase.guide?.button.target === "icebreaker") return phase;
    const guide = phaseGuide(template, phase.id);
    const saved = phase.guide;
    if (saved) {
      guide.headline = saved.headline;
      guide.via = saved.via;
      guide.focus = saved.focus;
      const [first, second, third] = saved.steps;
      guide.steps[0] = first;
      if (second.target !== "plaza" || second.label !== "看看破冰怎么玩") guide.steps[1] = second;
      if (third.target !== "plaza" || third.label !== "和身边的人互相介绍") guide.steps[2] = third;
    }
    return { ...phase, guide };
  });
}
