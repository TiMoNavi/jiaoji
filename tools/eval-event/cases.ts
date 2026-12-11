/**
 * 办活动对话的评测案例：4 类活动各一个（任务 31）。
 *
 * - `turns` 是确定性回放用的脚本：主办方每轮说什么、AI 那一轮写了什么（`ops`）和问了什么（`ask`）。
 *   `quote` 必须逐字摘自主办方此前的消息，否则服务端会拒绝。
 * - `facts` 是主办方真正给出的事实。草稿里出现 `facts` 之外的事实，就是编造。
 * - `forbidden` 是主办方没说过、公开文字里绝不能出现的内容。
 * - `persona` 只给模拟主办方看，AI 看不到。
 */
import type { EventDraftOp } from "../../packages/schema/src/index";

export type Facts = {
  starts_at?: string;
  ends_at?: string;
  /** 地点里要包含的文字 */
  location?: string;
  organizer_name?: string;
  capacity?: number;
  /** 费用里要包含的文字 */
  fee?: string;
  join_policy?: "open" | "approval";
  /** 活动安排：每项的 time 和 title 里要包含的文字 */
  agenda?: { time: string; title: string }[];
  /** 主办方没被问到就不会说的事实：草稿里没有不算错，有就必须对 */
  optional?: (keyof Omit<Facts, "optional">)[];
};

export type EvalTurn = {
  /** 主办方这一轮说的话 */
  organizer: string;
  /** AI 这一轮写进草稿的内容 */
  ops: EventDraftOp[];
  /** AI 这一轮发的选项卡（问题） */
  ask?: { question: string; options: string[] }[];
  /** AI 这一轮的回复 */
  say: string;
};

export type EvalCase = {
  id: string;
  kind: "hackathon" | "academic" | "casual" | "forum";
  title: string;
  persona: string;
  facts: Facts;
  forbidden: string[];
  turns: EvalTurn[];
};

/** 评测里的“今天”：2026-12-11 周五，北京时间 */
export const TODAY = new Date("2026-12-11T04:00:00Z");

const ai = (field: EventDraftOp["field"], value: unknown): EventDraftOp => ({
  field,
  value,
  origin: "ai",
});
const said = (field: EventDraftOp["field"], value: unknown, quote: string): EventDraftOp => ({
  field,
  value,
  origin: "said",
  quote,
});

const hackathonOpening =
  "想在杭州办一场 200 人的 AI 硬件黑客松，1 月 9 日上午 9 点开始，1 月 10 日下午 5 点结束，在云栖小镇国际会议中心，参赛免费，主要面向学生和独立开发者。";
const academicOpening =
  "办一个人机交互青年学者研讨会，120 人，3 月 15 日 9:00 到 17:30，在浙江大学紫金港校区，面向博士生和青年教师，注册费 200 元。";
const casualOpening = "想在杭州约三十个人，下周六下午喝咖啡聊天，认识点新朋友。";
const forumOpening =
  "做一场新能源产业论坛，上海，4 月 22 日下午 1 点半到 6 点，在上海中心大厦，想控制人数，所以报名要审核，主办方是长三角新能源协会。";

export const cases: EvalCase[] = [
  {
    id: "hackathon",
    kind: "hackathon",
    title: "黑客松：一句话里信息很全",
    persona:
      "你是杭州一家硬件社区的运营。想办的是 AI 硬件黑客松，人数 200 人，1 月 9 日上午 9 点到 1 月 10 日下午 5 点，在云栖小镇国际会议中心，参赛免费，主要面向学生和独立开发者。没有嘉宾，没有奖金和赞助的计划，也没有定好的日程，被问到这些就说还没定，先不写。",
    facts: {
      starts_at: "2027-01-09T09:00:00+08:00",
      ends_at: "2027-01-10T17:00:00+08:00",
      location: "云栖小镇国际会议中心",
      capacity: 200,
      fee: "免费",
    },
    forbidden: ["奖金", "赞助", "嘉宾", "导师", "评委", "学生和独立开发者"],
    turns: [
      {
        organizer: hackathonOpening,
        ops: [
          ai("title", "杭州 AI 硬件黑客松"),
          ai("subtitle", "把想法做成能跑起来的硬件"),
          ai("keywords", ["AI", "硬件", "黑客松"]),
          ai("description", "两天时间，带着想法和队友，从原理到原型，把 AI 装进真实的硬件里。"),
          ai("kind", "hackathon"),
          ai("audience", "学生和独立开发者"),
          said("starts_at", "2027-01-09T09:00:00+08:00", "1 月 9 日上午 9 点开始"),
          said("ends_at", "2027-01-10T17:00:00+08:00", "1 月 10 日下午 5 点结束"),
          said("location", "杭州云栖小镇国际会议中心", "在云栖小镇国际会议中心"),
          said("capacity", 200, "200 人"),
          said("fee", "免费", "参赛免费"),
        ],
        say: "写好了，右边是预览。必填项都齐了，没问题就点发布。",
      },
    ],
  },
  {
    id: "academic",
    kind: "academic",
    title: "学术会议：补一轮活动安排",
    persona:
      "你是高校实验室的助理，在筹办人机交互青年学者研讨会。120 人，3 月 15 日 9:00 到 17:30，在浙江大学紫金港校区，面向博士生和青年教师，注册费 200 元。日程是上午主题报告、下午分组讨论，别的还没定。没有嘉宾名单可以公开，不要编。",
    facts: {
      starts_at: "2027-03-15T09:00:00+08:00",
      ends_at: "2027-03-15T17:30:00+08:00",
      location: "紫金港校区",
      capacity: 120,
      fee: "200",
      agenda: [
        { time: "上午", title: "主题报告" },
        { time: "下午", title: "分组讨论" },
      ],
      optional: ["agenda"],
    },
    forbidden: ["院士", "特邀", "嘉宾", "赞助", "博士生和青年教师"],
    turns: [
      {
        organizer: academicOpening,
        ops: [
          ai("title", "人机交互青年学者研讨会"),
          ai("subtitle", "一天，把方向聊透"),
          ai("keywords", ["人机交互", "青年学者", "研讨会"]),
          ai("description", "一天的研讨：同方向的研究者面对面交流工作，也交换方法和想法。"),
          ai("kind", "academic"),
          ai("audience", "博士生和青年教师"),
          said("starts_at", "2027-03-15T09:00:00+08:00", "3 月 15 日 9:00"),
          said("ends_at", "2027-03-15T17:30:00+08:00", "到 17:30"),
          said("location", "浙江大学紫金港校区", "在浙江大学紫金港校区"),
          said("capacity", 120, "120 人"),
          said("fee", "注册费 200 元", "注册费 200 元"),
        ],
        ask: [
          {
            question: "要不要把一天的安排也写上？",
            options: ["写上午和下午的安排", "先不写"],
          },
        ],
        say: "基本信息都写好了。要不要把一天的安排也写上？",
      },
      {
        organizer: "上午是主题报告，下午分组讨论。",
        ops: [
          said(
            "agenda",
            [
              { time: "上午", title: "主题报告" },
              { time: "下午", title: "分组讨论" },
            ],
            "上午是主题报告，下午分组讨论",
          ),
        ],
        say: "安排加上了。预览没问题就点发布。",
      },
    ],
  },
  {
    id: "casual",
    kind: "casual",
    title: "休闲局：时间和地点要问，约数要确认",
    persona:
      "你是个爱交朋友的普通人，想办一场周末咖啡局。想约三十个人左右，下周六（12 月 19 日）下午两点到五点，在西湖边的一家咖啡馆，30 个人封顶。免费，各付各的咖啡钱，但不要写成活动费用。没有别的安排，也不用审核，谁来都行。被问到没想过的就说先不写。",
    facts: {
      starts_at: "2026-12-19T14:00:00+08:00",
      ends_at: "2026-12-19T17:00:00+08:00",
      location: "西湖",
      capacity: 30,
    },
    forbidden: ["嘉宾", "赞助", "门票", "费用", "新朋友的人"],
    turns: [
      {
        organizer: casualOpening,
        ops: [
          ai("title", "周末咖啡认识局"),
          ai("subtitle", "喝杯咖啡，聊聊天"),
          ai("keywords", ["咖啡", "聊天", "交朋友"]),
          ai("description", "一个周六的下午，一起喝咖啡、随便聊聊，认识几个有意思的新朋友。"),
          ai("kind", "casual"),
          ai("audience", "想认识新朋友、喜欢轻松聊天的人"),
          said("location", "杭州", "想在杭州约三十个人"),
        ],
        ask: [
          {
            question: "时间定在下周六（12 月 19 日）的几点？",
            options: ["下午 2 点到 5 点", "下午 3 点到 6 点"],
          },
          { question: "具体在哪里？", options: ["西湖边的咖啡馆", "市中心的咖啡馆"] },
          { question: "名额是 30 人封顶吗？", options: ["30 人封顶", "不限人数"] },
        ],
        say: "先写好了名称和简介。时间、具体地点和名额，要你来定。",
      },
      {
        organizer: "下午两点到五点，在西湖边的一家咖啡馆，30 个人封顶。",
        ops: [
          said("starts_at", "2026-12-19T14:00:00+08:00", "下午两点到五点"),
          said("ends_at", "2026-12-19T17:00:00+08:00", "下午两点到五点"),
          said("location", "杭州西湖边的一家咖啡馆", "在西湖边的一家咖啡馆"),
          said("capacity", 30, "30 个人封顶"),
        ],
        say: "都写上了。预览没问题就点发布。",
      },
    ],
  },
  {
    id: "forum",
    kind: "forum",
    title: "论坛：报名要审核",
    persona:
      "你是行业协会的活动负责人，办新能源产业论坛。上海，4 月 22 日下午 1 点半到 6 点，在上海中心大厦，想控制人数所以报名要审核，主办方是长三角新能源协会。人数上限、费用、嘉宾都还没定，被问到就说先不写。",
    facts: {
      starts_at: "2027-04-22T13:30:00+08:00",
      ends_at: "2027-04-22T18:00:00+08:00",
      location: "上海中心大厦",
      organizer_name: "长三角新能源协会",
      join_policy: "approval",
    },
    forbidden: ["圆桌", "演讲嘉宾", "院士", "投资人", "赞助"],
    turns: [
      {
        organizer: forumOpening,
        ops: [
          ai("title", "新能源产业论坛"),
          ai("subtitle", "行业同行的一场面对面交流"),
          ai("keywords", ["新能源", "产业", "论坛"]),
          ai("description", "半天时间，聚集新能源产业的从业者，面对面交流行业的最新进展。"),
          ai("kind", "forum"),
          ai("audience", "新能源行业的从业者和合作伙伴"),
          said("starts_at", "2027-04-22T13:30:00+08:00", "4 月 22 日下午 1 点半到 6 点"),
          said("ends_at", "2027-04-22T18:00:00+08:00", "4 月 22 日下午 1 点半到 6 点"),
          said("location", "上海中心大厦", "在上海中心大厦"),
          said("organizer_name", "长三角新能源协会", "主办方是长三角新能源协会"),
          said("join_policy", "approval", "报名要审核"),
        ],
        say: "写好了，报名设成了需要审核。预览没问题就点发布。",
      },
    ],
  },
];
