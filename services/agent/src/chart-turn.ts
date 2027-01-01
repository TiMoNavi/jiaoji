import type { SkillChartRef, UiShowSkillsArgs } from "@jiaoji/schema";
import type { Redis } from "./replay";
import { currentResults, recentTargets } from "./skill-charts";
import { chartEnabled, verifyChartReply, type SavedChart } from "./answers/chart-review";
import { checkedAnswer, peopleEvidence } from "./answers";
import { reviewed, type Reviewer } from "./answers/reviewer";
import {
  applied,
  earlier,
  missingReply,
  needsProof,
  noPeople,
  plainChartMessage,
  situations,
} from "./answers/missing";
import { skillCountQuestion } from "./event-question";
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
const eventView = /(?:全场|整场|全员|全体|本场)(?:的)?图(?:表)?(?=$|[吧呢吗呀啊了，。！？\s])/u;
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
  const positions = question.normalize("NFKC").match(new RegExp(positionInCards, "gu"));
  if (positions && new Set(positions).size > 1) return;
  if (eventView.test(question) || skillCountQuestion(question)) return "event";
  const kind = category(question);
  if (kind && /(?:能力|技能|对照|对比|个人)图(?!标|片)/u.test(question)) return kind;
  if (/分析|对照|对比|比较/u.test(question) && positionInCards.test(question.normalize("NFKC")))
    return kind;
  if (/我\s*(?:和|跟|与)\s*(?:TA|他|她|这位)\s*呢/iu.test(question)) return "pair";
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
  if (named.length) return { person: named[0] };
  const pronoun = /这位|这个人|他|她|TA/iu.test(question);
  const selected = pronoun && entries.find(({ id }) => id === latest?.selected);
  if (selected) return { person: selected };
  if (entries.length === 1 && pronoun) return { person: entries[0] };
  return {
    clarification: entries.length
      ? "你想看最近一批简卡里的第几位？"
      : "你想看哪一位？请先说说想认识什么样的人。",
  };
}

export function chartPlan(request: Turn, latest: Targets): Plan | undefined {
  const { module, assistant, content } = request;
  if (module !== "people" && module !== "activity") return;
  const requested = requestedChart(content.text);
  if (!requested) return;
  if (module !== "people" || !chartEnabled(assistant))
    return { kind: requested, hint: "本轮没有人物图表权限。请说明本场限制，不得声称已出图。" };
  const selection = requested === "event" ? undefined : target(content.text, latest);
  if (selection?.clarification) return { kind: requested, clarification: selection.clarification };
  const person = selection?.person;
  const kind = requested === "unspecified" && person ? "person" : requested;
  if (kind === "unspecified" || (kind !== "event" && !person))
    return { kind, clarification: "你想看哪一位、和自己对照，还是看看全场？" };
  const input =
    kind === "event"
      ? '只传 {"kind":"event"}，不带任何人的编号。'
      : "本轮需要 kind=" + kind + "，position=" + person!.position + "。";
  const hint =
    "用户正在提出新的出图请求。本轮尚未出图。即使刚刚看过同一张图，也必须在本轮重新调用 ui_show_skills_mcp_jiaoji-ui。" +
    input +
    "只需调用一次，等工具成功后根据本轮 conclusion 说结论。不要复述出图或操作步骤。没有成功就说明原因和下一步。";
  const expectedChart: UiShowSkillsArgs =
    kind === "event" ? { kind } : { kind, person_id: person!.id };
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
const retry = "这张图刚才没放出来。你想看哪一位，还是看全场？再说一次我重新画。";
const closed = "这类图现在还看不了。先把你的画像发布出来，本场也开放找人后就能看。";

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

type Results = Awaited<ReturnType<typeof currentResults>>;
type Reply = { text: string; review?: SavedChart };

async function chartConclusion(
  request: Turn,
  card: Results["charts"][number],
  text: string,
  reviewer?: Reviewer,
): Promise<Reply> {
  const { assistant, recheck } = request;
  const confirm = async () => {
    const current = await recheck?.([card.event]);
    return !!current && chartEnabled(current) && current.event_id === assistant?.event_id;
  };
  if (!(await confirm())) return { text: closed };
  const reply = await verifyChartReply(
    request,
    card.ref,
    card.key,
    text,
    request.content.text,
    reviewer,
  ).catch(() => null);
  if (!reply || !(await confirm())) return { text: "图上的资料刚刚有变化，麻烦再问我一次。" };
  return reply;
}

async function peopleConclusion(
  request: Turn,
  found: NonNullable<Results["found"]>,
  text: string,
  reviewer?: Reviewer,
) {
  const allowed = async () => {
    const current = await request.recheck?.([found.event]);
    return (
      !!current?.enabled &&
      current.purpose !== "activity" &&
      current.tools.includes("match.find") &&
      current.event_id === request.assistant?.event_id
    );
  };
  const closedFound = { text: "这几位的资料刚刚有变化，麻烦回到本场重新找一次。" };
  if (!(await allowed())) return closedFound;
  const evidence = peopleEvidence(found.card.args.people);
  const answer = await checkedAnswer(reviewer, evidence, text, request.content.text);
  // 核对要等模型，期间本人可能撤回资料。交付前再确认一次。
  return (await allowed()) ? { text: answer } : closedFound;
}

/** 这一轮没有人物资料。正常聊天放行，只有点名或报人数时才改，改不了再用兜底的话。 */
async function withoutPeople(
  reviewer: Reviewer | undefined,
  request: Turn,
  text: string,
  note: string,
  otherwise: string,
) {
  const answer = await reviewed(reviewer, { question: request.content.text, text, note });
  return { text: answer ?? otherwise };
}

/** 接着聊前面推荐过的人，例如“那我怎么开口”。最近那批简卡仍能看时，才拿来当依据。 */
async function rememberedPeople(
  redis: Redis,
  request: Turn,
  text: string,
  applying: boolean,
  reviewer?: Reviewer,
) {
  const { id, content, recheck } = request;
  const latest = await recentTargets(redis, id, content.text).catch(() => undefined);
  const visible = async () =>
    !!latest && !!(await Promise.resolve(recheck?.([latest.event])).catch(() => undefined));
  const data = latest && (await visible()) ? peopleEvidence(latest.people) : undefined;
  const question = content.text;
  const note = (applying ? applied : "") + earlier;
  const answer = await reviewed(reviewer, { question, text, data, note });
  if (answer && data && !(await visible())) return { text: missingReply(text) };
  return { text: answer ?? missingReply(text) };
}

async function activityAnswer(
  redis: Redis,
  request: Turn,
  after: number,
  text: string,
  reviewer?: Reviewer,
) {
  if (!needsProof(request.content.text, text)) return { text };
  const eventId = request.assistant?.event_id;
  if (request.module !== "activity" || !eventId) return { text: closed };
  const result = await currentResults(redis, request.id, eventId, after).catch(() => null);
  const access = { people: false, activity: result?.access.activity === true };
  if (access.activity && !needsProof(request.content.text, text, access)) return { text };
  return withoutPeople(
    reviewer,
    request,
    text,
    "用户还不能找人和看人，这一轮也没有查到活动资料",
    "这个我手上没有资料，说不准。你可以问问主办方，或者换个活动里的事问我。",
  );
}

/** 没要看图的一轮。找到人、没找到人、接着聊前面的人，各按手上的资料核对。 */
async function spokenAnswer(
  redis: Redis,
  request: Turn,
  { found, missing, access, applying }: Results,
  text: string,
  reviewer?: Reviewer,
) {
  if (found) return peopleConclusion(request, found, text, reviewer);
  if (missing)
    return withoutPeople(reviewer, request, text, situations[missing], noPeople(missing));
  if (needsProof(request.content.text, text, access))
    return rememberedPeople(redis, request, text, applying, reviewer);
}

export async function chartAnswer(
  redis: Redis,
  request: Turn,
  after: number,
  plan: Plan | undefined,
  text: string,
  reviewer?: Reviewer,
): Promise<Reply> {
  const claim = chartClaim(text, plan);
  const { module, assistant, id } = request;
  const ordinary = !claim && (!plan || plainChartMessage(text.trim()));
  if (module !== "people" || !assistant?.event_id)
    return ordinary ? activityAnswer(redis, request, after, text, reviewer) : { text: closed };
  const delivered = await currentResults(redis, id, assistant.event_id, after).catch(() => null);
  if (!delivered) return { text: "我这边刚才没查成，过一会儿再问我一次吧。" };
  if (!delivered.charts.length && !plan) {
    const reply = await spokenAnswer(redis, request, delivered, text, reviewer);
    if (reply) return reply;
  }
  if (!delivered.charts.length && ordinary && !delivered.chartAttempt) return { text };
  if (!chartEnabled(assistant)) return { text: closed };
  const claimed = claim && charts.test(claim) ? category(claim, true) : undefined;
  const kind = plan?.kind === "unspecified" ? undefined : plan?.kind;
  const card = delivered.charts.at(-1);
  if (
    !card ||
    (kind && card.ref.kind !== kind) ||
    (claimed && card.ref.kind !== claimed) ||
    (plan?.expectedChart?.person_id && card.ref.person_id !== plan.expectedChart.person_id)
  )
    return { text: retry };
  return chartConclusion(request, card, text, reviewer);
}
