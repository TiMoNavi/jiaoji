import type { ResolvedAssistant, SkillChartRef, UiShowSkillsArgs } from "@jiaoji/schema";
import type { Redis } from "./replay";
import { currentCharts, type recentTargets } from "./skill-charts";
import type { Turn } from "./turn";

type Kind = SkillChartRef["kind"];
type Targets = Awaited<ReturnType<typeof recentTargets>>;
type Plan = {
  kind: Kind | "unspecified";
  expectedChart?: UiShowSkillsArgs;
  clarification?: string;
  hint?: string;
};

const charts =
  /图表|能力图|技能图|分布图|对照图|对比图|雷达图|柱状图|条形图|张图|出图|绘图|画图|图里|图中|(?:的|看|个|幅)图(?=$|[吧呢吗了，])|\b(?:charts?|graphs?)\b/iu;
const all =
  /全场|整场|全员|全体|所有(?:人|成员|参加者)|大家|本场(?:的)?(?:人|成员|参与者)|全活动|everyone|event[- ]wide/iu;
const comparison =
  /对照|对比|比较|互补|补足|比一比|双方|两人|[我你您](?:和|与|跟)|(?:和|与|跟)[我你您]|compare|comparison/iu;
const individual = /个人|单人|这位|这个人|这人|他|她|\bta\b|单独|individual|person/iu;
const positionInCards = /第\s*([\d零〇一二两三四五六七八九十百]+)\s*(?:位|个|张简?卡)/u;
const abilities = /能力|技能|专长|擅长|会什么|能做什么|强项|才艺|特长|skills?|abilities/iu;
const noChart =
  /(?:不要|别|不必|不用|无需|不需要).{0,8}(?:图|展示|画)|(?:这|上|刚才|之前).{0,6}图.{0,12}(?:什么意思|怎么看|怎么读|代表什么|为什么|如何理解|解读|解释)/u;
const clauses = /[，,。；;！!？?\n]/u;
const scheduling =
  /(?:日程|议程|排期|流程|赛程|时间安排|时刻表).{0,6}(?:图表|张图)|图表.{0,6}(?:日程|议程|赛程|排期)/u;
const profession =
  /图表(?:设计|制作|开发|绘制)(?:师|者|人员)?|(?:找|认识|推荐|介绍|有没有|谁|候选|(?<!第)[\d一二两三四五六]位).{0,18}(?:会|能(?!力)|擅长|懂|熟悉|做).{0,12}(?:画图|绘图|图表|制图)/u;

// “图表”也可能是日程或职业用语。只影响出图提示，不改变交给找人工具的问题或候选。
function otherTopic(part: string) {
  return scheduling.test(part) || profession.test(part);
}

function category(text: string, claim = false): Kind | undefined {
  if (all.test(text)) return "event";
  if (comparison.test(text)) return "pair";
  const person = claim
    ? /个人|单人|单独|individual/iu.test(text)
    : individual.test(text) || positionInCards.test(text.normalize("NFKC"));
  if (person) return "person";
}

export function requestedChart(text: string) {
  const question = text
    .split(clauses)
    .filter((part) => !otherTopic(part))
    .join("，");
  if (noChart.test(question)) return;
  const kind = category(question);
  // “分布”说明要看什么，范围由明确的全场、双方或已展示的人选决定。
  const distribution = /(?:能力|技能)分布/u.test(question);
  const analyze =
    /(?:分析|展示|统计|可视化|看看).{0,8}(?:能力|技能|专长|强项)|(?:能力|技能)(?:分析|统计|可视化)|show|analy[sz]e/iu.test(
      question,
    );
  const overview =
    kind === "event" && abilities.test(question) && /什么|哪些|多少|几人/u.test(question);
  const asks = /看|展示|生成|画|做(?:个|一)|出图|放|给|来[份张]|重发|show|draw|make/iu.test(
    question,
  );
  if (
    !overview &&
    !distribution &&
    !(kind && analyze && abilities.test(question)) &&
    !(charts.test(question) && (asks || abilities.test(question) || question.length <= 8))
  )
    return;
  return kind ?? "unspecified";
}

function enabled(assistant?: ResolvedAssistant) {
  return (
    assistant?.purpose !== "activity" &&
    assistant?.enabled !== false &&
    !!assistant?.event_id &&
    assistant.tools.includes("match.find") &&
    assistant.tools.includes("ui.show_skills")
  );
}

function target(question: string, latest: Targets) {
  const entries = latest?.entries ?? [];
  const named = entries.filter((entry) => entry.named);
  const ordinal = positionInCards.exec(question.normalize("NFKC"))?.[1];
  if (ordinal) {
    const position =
      Number(ordinal) || Array.from("一二三四五六").indexOf(ordinal.replace("两", "二")) + 1;
    const person = entries.find((entry) => entry.position === position);
    if (!entries.length)
      return { clarification: "还没有可按序号选择的简卡，请先告诉我想认识什么样的人。" };
    if (!person)
      return {
        clarification: "最近一批只有 " + entries.length + " 张简卡，请按卡片顺序告诉我想看第几位。",
      };
    if (named.length && !person.named)
      return { clarification: "名字和序号对应不上，请按最近一批简卡确认要看第几位。" };
    return { person };
  }
  if (named.length > 1)
    return { clarification: "这个名字对应多位人选，请按最近一批简卡告诉我想看第几位。" };
  return { person: named[0] };
}

export function chartPlan(request: Turn, latest: Targets): Plan | undefined {
  const { module, assistant, content } = request;
  if (module !== "people" && module !== "activity") return;
  const requested = requestedChart(content.text);
  if (!requested) return;
  if (module !== "people" || !enabled(assistant))
    return { kind: requested, hint: "本轮没有人物图表权限。请说明本场限制，不得声称已出图。" };
  const selection = requested === "event" ? undefined : target(content.text, latest);
  if (selection?.clarification) return { kind: requested, clarification: selection.clarification };
  const person = selection?.person;
  const kind = requested === "unspecified" && person ? "person" : requested;
  const input =
    kind === "event"
      ? '只传 {"kind":"event"}，不带任何人的编号。'
      : kind === "unspecified"
        ? "按本次提问选择图表类型，无法判断就先问要看哪种图。"
        : "本轮需要 kind=" +
          kind +
          (person ? "，position=" + person.position + "。" : "。人选不清就先问是哪一位。");
  const hint =
    "用户正在提出新的出图请求。本轮尚未出图。即使刚刚看过同一张图，也必须在本轮重新调用 ui_show_skills_mcp_jiaoji-ui。" +
    input +
    "只需调用一次，必须等本次工具成功后再说明已展示。之前的回答和图表不算本轮结果。没有成功就说明原因和下一步。";
  const expectedChart: UiShowSkillsArgs | undefined =
    kind === "event"
      ? { kind }
      : person && kind !== "unspecified"
        ? { kind, person_id: person.id }
        : undefined;
  return { kind, expectedChart, hint };
}

const confirmation =
  /(?:已(?:经)?|刚刚?)[^，。！？\n]{0,14}(?:出图|绘制|画好|生成|展示|显示|放|添|发|呈现|插入|做好|整理|准备|就绪|完成|送达|打开)|(?:生成|展示|显示|发出|放入|放进|放在|画好|做好|出来|弹出|发送|插入|打开)(?:了|啦|好|在|至|到)|(?:图表?|结果).{0,6}(?:如下|在这里|在下方|在上方|在对话|出来了|见下)|如下图|如图所示|here(?:'s| is) (?:your |the )?chart|(?:generated|displayed|added|sent) (?:the |a )?chart/iu;
const presenting =
  /(?:这(?:里)?(?:就)?是|下面是|以下是|请看|见下方).{0,18}(?:图|chart)|(?:点击|点开|展开|查看).{0,12}(?:原话|出处|每项|图表|分布图|能力图|对照图)/iu;
const refusal =
  /没有权限|无法|不能|未能|不可用|不支持|没(?:有)?(?:能|法|成功|生成|展示|显示)|暂未|尚未|未开放|未开启|没开|失败|重试|先发布|unavailable|cannot/iu;
const clarify =
  /先选|哪(?:个|位|一位|种|张)|第几位|请问|请先|请明确|请确认|请告诉|需要你|(?:要|想|指|需要).{0,14}(?:还是|吗|么)|which (?:person|one)/iu;
const retry = "这次没有成功显示所需的图表，请重新提问，并说明想看谁或全场。";
const closed = "暂时不能查看这类图表，请先发布画像并确认本场已开放找人和看人。";

// 分句核对。“已展示人选”不是出图确认，后接追问也不能抹掉前面的出图承诺。
function chartClaim(answer: string, plan?: Plan) {
  return answer.split(clauses).find((part) => {
    if (otherTopic(part) || refusal.test(part)) return false;
    const explicit = charts.test(part);
    if (!explicit && (!plan || /候选|简卡|名片|人选|卡片|名单|成员|朋友|日程|资料/u.test(part)))
      return false;
    if (confirmation.test(part)) return true;
    return !clarify.test(part) && presenting.test(part);
  });
}

export async function chartAnswer(
  redis: Redis,
  request: Turn,
  after: number,
  plan: Plan | undefined,
  text: string,
) {
  const claim = chartClaim(text, plan);
  if (!claim && (!plan || refusal.test(text) || clarify.test(text))) return text;
  const { module, assistant, id, recheck } = request;
  if (module !== "people" || !enabled(assistant) || !assistant?.event_id) return closed;
  const delivered = await currentCharts(redis, id, assistant.event_id, after).catch(() => null);
  if (!delivered) return "暂时无法核对本轮图表，请稍后重试。";
  const claimed = claim && charts.test(claim) ? category(claim, true) : undefined;
  const kind = plan?.kind === "unspecified" ? undefined : plan?.kind;
  const card = delivered.find(
    ({ ref }) =>
      (!kind || ref.kind === kind) &&
      (!claimed || ref.kind === claimed) &&
      (!plan?.expectedChart?.person_id || ref.person_id === plan.expectedChart.person_id),
  );
  if (!card) return retry;
  const checked = await recheck?.([card.event]);
  if (checked && (!enabled(checked) || checked.event_id !== assistant.event_id)) return closed;
  return text.trim() || "点开图表里的条目，可以查看原话和出处。";
}
