import { randomUUID } from "node:crypto";
import { BUILTIN_LENSES, type EventContext, type EventTemplateId } from "@jiaoji/schema";
import { InMemoryExposure } from "../../src/exposure";
import { find } from "../../src/pipeline";
import { createMatchModels, type ChatFn, type ChatRequest } from "../../src/models";
import type { CardFact, MatchCard, MatchContext } from "../../src/types";

// 固定六类五段的虚构活动，测试不依赖 event 服务的实现。
const phases = {
  hackathon: [
    ["signup", "报名", "认识参赛者"],
    ["team", "组队", "找到角色互补的队友"],
    ["build", "开发", "技术求助与交流"],
    ["demo", "路演", "看项目、找合作"],
    ["after", "回顾", "长期合作"],
  ],
  academic: [
    ["pre", "报名", "找到同方向的人"],
    ["checkin", "签到", "认识参加同一场报告的人"],
    ["session", "听会", "围绕报告交流"],
    ["break", "交流", "短时间认识合作者"],
    ["after", "回顾", "深入交流"],
  ],
  casual: [
    ["checkin", "报名", "先认识一两个人"],
    ["icebreak", "破冰", "找到共同话题"],
    ["group", "玩", "和合得来的人一组"],
    ["free", "收尾", "聊得来"],
    ["after", "回顾", "保持联系"],
  ],
  forum: [
    ["pre", "报名", "认识关注相同议题的人"],
    ["talk", "演讲", "找到关心同一问题的人"],
    ["panel", "圆桌", "交换观点"],
    ["expo", "展区", "业务合作与招聘"],
    ["after", "回顾", "跟进聊过的合作"],
  ],
  academy: [
    ["pre", "报名", "认识同学"],
    ["checkin", "报到", "找到同组同学"],
    ["during", "体验", "交流作品与方法"],
    ["wrap", "收尾", "分享学习心得"],
    ["after", "回顾", "继续交流"],
  ],
  custom: [
    ["pre", "报名", "提前认识想见的人"],
    ["checkin", "集合", "找到同行的人"],
    ["during", "同行", "当面交流"],
    ["wrap", "分享", "交流途中见闻"],
    ["after", "回顾", "保持联系"],
  ],
} satisfies Partial<Record<EventTemplateId, [string, string, string][]>>;

export const scenes = (Object.keys(phases) as (keyof typeof phases)[]).flatMap((template) =>
  phases[template].map(([id, label, goal], index) => ({
    template,
    id,
    label,
    goal,
    version: index + 1,
  })),
);

export const eventId = randomUUID();
export const viewerId = randomUUID();
export const query = "我想认识做室内导览的人";

export function happening(scene: (typeof scenes)[number]): EventContext {
  const template = scene.template;
  return {
    id: eventId,
    title: "巷口的室内导览",
    description: "围绕无障碍线路和楼层定位交流",
    location: "不发给模型的大厅",
    code: "UNUSED-CODE",
    registered_count: 1234,
    phase_version: scene.version,
    current_phase: scene.id,
    phase_gap: false,
    profile: {
      kind: template === "academy" ? "custom" : template,
      template_id: template,
      size: 200,
      audience: "参与无障碍地图制作的人",
      version: 9,
      phases: phases[template].map(([id, label, goal]) => ({ id, label, goal })),
      lens: BUILTIN_LENSES.pro,
      facets: ["不传递内部分类"],
      match_goals: ["其他阶段的目标"],
      contact_defaults: {},
    },
  };
}

export function frame(scene = scenes[1]!): MatchContext {
  const event = happening(scene);
  return {
    eventId,
    template: scene.template,
    title: event.title,
    description: event.description,
    audience: event.profile.audience,
    phase: { id: scene.id, label: scene.label, goal: scene.goal },
    phaseVersion: scene.version,
    phaseGap: false,
  };
}

export function cardOf(
  text: string,
  role: CardFact["role"] = "evidence",
  block = "experience",
): MatchCard {
  return {
    eventId,
    userId: randomUUID(),
    facts: [{ id: "f_" + randomUUID().slice(0, 8), text, role, block }],
  };
}

export const team = () => cardOf("愿意加入导览小队和队友分工协作", "offer", "offers");
export const support = () => cardOf("排查过室内导览的定位漂移，修复了断连故障");
export const author = () =>
  cardOf("本场作品《廊桥导览》的作者，演示了路线计算", "evidence", "projects");

function firstFact(block: string) {
  const found = /<fact id="([^"]+)"[^>]*>([^<]*)<\/fact>/u.exec(block);
  if (!found) throw new Error("没有发送可核验事实");
  return { fact: found[1]!, quote: found[2]! };
}

function ratings(body: string) {
  return [...body.matchAll(/<candidate id="([^"]+)">([\s\S]*?)<\/candidate>/gu)].map((row) => {
    const evidence = firstFact(row[2]!);
    return {
      candidate: row[1],
      fits: [{ criterion: "c1", level: 2, facts: [evidence.fact], quote: evidence.quote }],
    };
  });
}

function reply({ user, label }: ChatRequest) {
  if (label === "意图理解") return { status: "ok", intent: { goal: query, helpKind: "导览交流" } };
  if (label === "需求推理")
    return [
      {
        id: "a1",
        label: "做过导览",
        description: "导览设计经验",
        concepts: ["导览"],
        criteria: [{ id: "c1", text: "是否做过导览", importance: "must" }],
      },
    ];
  if (label === "批量评估") return ratings(user);
  if (label === "推荐文案")
    return {
      headline: "可以请教导览实践。",
      evidence: [firstFact(user.split("<ta>").at(-1)!)],
    };
  if (label === "文案核对") return { unsupported: [] };
  if (label === "追问回答") return "可以从导览实践聊起。";
  throw new Error("不应有额外调用");
}

export function recordedChat() {
  const sent: ChatRequest[] = [];
  const chat: ChatFn = async (request) => {
    sent.push(request);
    const response = reply(request);
    return { content: typeof response === "string" ? response : JSON.stringify(response) };
  };
  return { sent, chat };
}

export async function search(
  context: MatchContext | undefined,
  cards: MatchCard[],
  chat: ChatFn,
  asker?: MatchCard,
  isCitable?: (fact: CardFact, card: MatchCard) => boolean,
) {
  const result = await find({
    context,
    query,
    askerId: viewerId,
    asker,
    isCitable,
    models: createMatchModels(chat),
    recall: {
      async candidates() {
        return cards.map((card) => ({ card }));
      },
    },
    ledger: new InMemoryExposure(0),
    now: 1,
  });
  if (result.status === "clarify") throw new Error("虚构问题已明确");
  return result;
}
