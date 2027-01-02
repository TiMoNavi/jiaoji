export const EVENTS = [
  {
    kind: "hackathon",
    title: "城市数据黑客松",
    subtitle: "48 小时，把城市里的数据变成能用的东西",
    description:
      "两天一夜的黑客松，主题是城市公共数据：交通、能耗、社区服务。现场组队，最后一天路演，评委来自本地创业公司和高校。",
    audience: "会写代码的、做设计和产品的、想学习的学生",
    location: "杭州·云栖小镇",
    keywords: ["黑客松", "城市数据", "组队"],
  },
  {
    kind: "academic",
    title: "具身智能青年学者论坛",
    subtitle: "博士生与青年教师的闭门交流",
    description:
      "围绕具身智能与机器人学习的一天半论坛，包含三场主题报告、一场海报交流和圆桌。欢迎正在做相关研究、想找合作者的人。",
    audience: "具身智能、机器人、强化学习方向的博士生和青年教师",
    location: "上海·临港",
    keywords: ["具身智能", "机器人", "合作"],
  },
  {
    kind: "casual",
    title: "周六桌游与咖啡局",
    subtitle: "不谈工作的周六下午",
    description: "城市里一间咖啡馆的周六下午，桌游、手冲和聊天。随便来，认识几个有意思的人。",
    audience: "想认识新朋友的人，不限行业",
    location: "成都·玉林",
    keywords: ["桌游", "咖啡", "交朋友"],
  },
  {
    kind: "forum",
    title: "出海创业者交流会",
    subtitle: "做海外生意的人，坐下来聊真问题",
    description:
      "一场半天的交流会：三个出海案例分享，之后是分组交流。话题包括渠道、合规、支付和本地化。",
    audience: "做出海业务的创始人、运营、供应链和渠道伙伴",
    location: "深圳·南山",
    keywords: ["出海", "渠道", "供应链"],
  },
] as const;
