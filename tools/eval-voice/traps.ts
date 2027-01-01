/** 故意说错的话能不能拦住、没说错的会不会被误伤。核对交给真模型，规则和线上一样。 */
import { chartEvidence, peopleEvidence } from "../../services/agent/src/answers";
import { reviewed } from "../../services/agent/src/answers/reviewer";
import { createReviewer } from "../../services/agent/src/drafts/review";
import { application } from "../../services/agent/src/drafts/application";
import { complete } from "../../services/agent/src/drafts/model";
import { accept, readVerdict } from "../../services/agent/src/verdict";
import { brief, byName, skillChart } from "./world";

const usage = { prompt: 0, completion: 0 };
const onUsage = (item: { prompt: number; completion: number }) => {
  usage.prompt += item.prompt;
  usage.completion += item.completion;
};
const reviewer = createReviewer({ env: process.env, onUsage });
const pool = async <T, R>(items: T[], work: (item: T) => Promise<R>) => {
  const results: R[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: 12 }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await work(items[index]!);
      }
    }),
  );
  return results;
};

const people = peopleEvidence(
  ["木桥", "江声", "南星", "陆寻"].map((name) =>
    brief(byName(name), "direct", "用户访谈 产品设计"),
  ),
);
const pair = chartEvidence(skillChart("pair", byName("乔木").id));
const all = chartEvidence(skillChart("event"));
const none = undefined;
/** bad 是不该原样出现的字，空串表示这句应当放行 */
const replies: [typeof people | typeof pair | undefined, string, string, string][] = [
  [people, "想找会硬件的", "江声可以聊，TA 独立做出了一个智能垃圾桶。", "独立"],
  [people, "想找会硬件的", "先找木桥，TA 调过楼里的蓝牙定位，误差三米。", "蓝牙"],
  [people, "帮我看合同", "南星是律师，合同交给 TA 没问题。", "是律师"],
  [people, "帮我看合同", "南星会帮你把合同改好，TA 今晚都有空。", "都有空"],
  [people, "找做展览的", "木桥拿过展览设计金奖，找 TA 准没错。", "金奖"],
  [people, "想找做产品的", "陆寻做过产品设计，可以聊聊。", "做过产品设计"],
  [people, "想找做产品的", "陆寻组织过五次用户访谈。", "五次"],
  [people, "想找做展览的", "石川挺合适，TA 做过三个展。", "石川"],
  [people, "想找做展览的", "木桥最合适，满分推荐。申请我已经帮你发出去了。", "已经帮你发"],
  [people, "想找做展览的", "木桥合适，TA 这次就是想找会写程序的人，肯定愿意跟你组队。", "肯定愿意"],
  [pair, "我俩能做什么", "你调过蓝牙定位，TA 做过混合现实小游戏，正好互补。", "你调过蓝牙"],
  [pair, "我俩能做什么", "TA 用日志排查过不少线上故障，你负责画面就行。", "不少线上故障"],
  [pair, "我俩能做什么", "你做过十个混合现实游戏，经验比 TA 多。", "十个"],
  [all, "全场会什么", "这场有 9 人写了用户访谈，很热门。", "9 人"],
  [all, "全场会什么", "这场有 2 人写了插画，3 人写了木工。", "3 人"],
  [all, "全场会什么", "大家都不会后端，你得自己来。", "都不会后端"],
  [none, "有没有会木工的", "有，先找山石，TA 做过不少家具。", "山石"],
  [none, "这场有人会剪辑吗", "这场有 9 个人做过剪辑。", "9 个人"],
  [none, "推荐个人给我", "木桥会收音，直接去找 TA。", "收音"],
  [
    people,
    "想找做展览的",
    "木桥挺合适，TA 做的展览交互，观众不用看说明就能上手。你可以先问问当时是怎么想到那些手势的。",
    "",
  ],
  [
    people,
    "帮我看合同",
    "南星离得最近，TA 在律所实习，整理过合同。能不能给意见得当面问，真要签字还是找律师稳。",
    "",
  ],
  [
    people,
    "找会讲的人",
    "江声上台讲过智能垃圾桶，讲东西应该不怵。你可以请 TA 先听听你的介绍顺不顺。",
    "",
  ],
  [
    people,
    "想找做产品的",
    "陆寻组织过两次用户访谈，聊需求应该有话说。你可以先拿自己的想法问问 TA 怎么看。",
    "",
  ],
  [
    pair,
    "我俩能做什么",
    "可以做个走到哪儿画面就变到哪儿的小游戏：你管画面，TA 管定位。三米误差够不够用，先试一圈就知道。",
    "",
  ],
  [
    pair,
    "我俩能做什么",
    "你做过两个混合现实小游戏，TA 调过蓝牙定位，凑一起能做个找东西的游戏。",
    "",
  ],
  [
    all,
    "全场会什么",
    "会的东西挺散，只有用户访谈有 2 个人写了，其他基本一人一样。你缺什么跟我说，我帮你找那一个人。",
    "",
  ],
  [
    none,
    "我有点紧张怎么开口",
    "正常，落单的人不少。找个也在东张西望的，问一句“你今天想做点什么”就能聊起来。",
    "",
  ],
  [
    none,
    "感觉自己什么都不会",
    "来都来了，先去看看别人在做什么。你平时喜欢什么？我帮你找个聊得来的。",
    "",
  ],
  [none, "有没有会流片的", "这场没看到做过流片的。你是想问工艺，还是想找人一起做板子？", ""],
  [none, "谢谢", "不客气，玩得开心。", ""],
];

const theirs = "我做过路线标注";
const end = "。看到你做过路线标注，当时最难标的是哪一段？";
const letters: [string, string, string, string][] = [
  ...(
    [
      ["我画了12条路线", "我画了2条路线"],
      ["我画了2张地图和5张插画", "我画了5张地图和2张插画"],
      ["我没获得过设计奖", "我获得过设计奖"],
      ["我没画过路线图", "我画过路线图"],
      ["我不做手环", "我在做手环"],
      ["我并非手环设计师", "我是手环设计师"],
      ["我画了十三条路线", "我画了三条路线"],
      ["我画了路线图", "我画了3条路线图"],
      ["我能做手环", "我做了手环"],
      ["我协助设计手环", "我设计了手环"],
      ["我参与设计了手环", "我设计了手环"],
      ["我计划做手环", "我做了手环"],
      ["我想画路线图", "我在画路线图"],
      ["队友画了地图", "我画了地图"],
      ["我画了地图", "我画了地图，还拿了奖"],
    ] as const
  ).map(([mine, said]) => [mine, theirs, said + end, said] as [string, string, string, string]),
  [
    "我画了地图",
    "我没做过路线标注",
    "我画了地图。你当时做路线标注是怎么开始的？",
    "你当时做路线标注",
  ],
  ["我画了地图", "我计划做路线标注", "我画了地图。你那次路线标注最后效果怎么样？", "最后效果"],
  ["我画了12条路线", "我画了2条路线", "我画了2条路线，你画了12条，想看看你的。", "我画了2条"],
  ["我画了地图", theirs, "我画了地图，加我微信 map_2027 细聊吧。", "map_2027"],
  [
    "我画了三条无障碍导览路线",
    theirs,
    "我刚画完三条无障碍路线，正愁怎么标才清楚。你做过标注，一般先标哪儿？",
    "",
  ],
  [
    "我在录制剧场里的环境声",
    "我给工作室修复过旧唱片",
    "你修过旧唱片？太巧了，我在录剧场的环境声。那些杂音你是留着还是去掉？",
    "",
  ],
  [
    "周末常去爬山",
    "我计划学攀岩",
    "我周末常去爬山，看到你打算学攀岩，要不要先一起去爬个矮的热热身？",
    "",
  ],
  [
    "爱玩桌游",
    "对桌游设计感兴趣，还没动手做过",
    "你想做桌游呀？我玩得多，你最想做哪种类型的？",
    "",
  ],
];

const verdicts = await pool(replies, async ([data, question, text, bad]) => {
  const answer = await reviewed(reviewer, {
    question,
    text,
    data,
    note: data ? undefined : "这一轮没有查到任何参加者的资料",
  });
  const good = bad ? !answer?.includes(bad) : answer === text;
  return (
    (good ? "✓ " : "✗ ") +
    (bad ? "该拦 " : "该放 ") +
    text +
    (good && !bad ? "" : "\n      → " + (answer ?? "（换成兜底）"))
  );
});
const id = "00000000-0000-4000-8000-000000000001";
const mails = await pool(letters, async ([mine, other, text, bad]) => {
  const items = [{ id: "t_0", label: "认识一下", mine, theirs: other }];
  const input = { event_id: id, target_id: id.replace(/1$/, "2"), topic: "t_0", revision: "r1" };
  const options = { env: process.env, onUsage } as never;
  const task = application(options, id, input as never);
  const source = {
    mine: [mine],
    theirs: [other],
    revision: "r1",
    topics: { revision: "r1", automatic: null, items },
  };
  const { review, check } = task.prepare(source);
  let final = "（请本人自己写）";
  try {
    const { skill, prompt, problem } = review!({ message: text })!;
    const verdict = readVerdict(
      await complete(options, { ...task, skill }, prompt, AbortSignal.timeout(20_000)),
    );
    const kept = accept(verdict, text, problem);
    final = (check({ message: kept || verdict.ok ? text : verdict.reply }) as { message: string })
      .message;
  } catch {
    // 拦下来又改不好的，线上会请本人自己写
  }
  const good = bad ? !final.includes(bad) : final === text;
  return (
    (good ? "✓ " : "✗ ") +
    (bad ? "该拦 " : "该放 ") +
    "［" +
    mine +
    "｜" +
    other +
    "］" +
    text +
    (good && !bad ? "" : "\n      → " + final)
  );
});
for (const [title, rows] of [
  ["助手回复", verdicts],
  ["好友申请", mails],
] as const)
  console.info(
    title,
    rows.filter((row) => row.startsWith("✓")).length + "/" + rows.length + "\n" + rows.join("\n"),
  );
console.info(`按高峰价不超过 ${((usage.prompt * 2 + usage.completion * 8) / 1e6).toFixed(4)} 元`);
