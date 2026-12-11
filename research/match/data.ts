import { ProfileData, SHORT_ID_ALPHABET } from "../../packages/schema/src/index";
import type { FactInput, LensKind, TemplateId } from "../../packages/schema/src/index";

export type Topic = readonly [offer: string, request: string];
export type Phase = "opening" | "working" | "closing";
export type PairKind = "complement" | "interest" | "blind";
export type Gold = { a: string; b: string; phase: Phase; kind: PairKind };
export type Person = {
  id: string;
  eventId: string;
  matchConsent: boolean;
  blindOptIn: boolean;
  profile: ProfileData;
};

const settings: readonly {
  lens: LensKind;
  template: TemplateId;
  name: string;
  topics: readonly Topic[];
}[] = [
  {
    lens: "hackathon",
    template: "bento",
    name: "模拟硬件黑客松",
    topics: [
      ["PCB 布线", "电路板走线"],
      ["结构设计", "机械外壳"],
      ["焊接返修", "换贴片元件"],
      ["边缘推理", "端侧模型"],
      ["实时固件", "嵌入式调度"],
      ["串口调试", "UART 排错"],
      ["演示剪辑", "录产品短片"],
      ["无线配网", "蓝牙联网"],
      ["接口测量", "读总线波形"],
      ["手势交互", "动作输入"],
      ["功耗测量", "找掉电原因"],
      ["前端看板", "浏览器数据面板"],
    ],
  },
  {
    lens: "academic",
    template: "academic",
    name: "模拟跨学科研讨会",
    topics: [
      ["因果推断", "识别干预效果"],
      ["语料标注", "人工编码文本"],
      ["单细胞测序", "分析细胞表达数据"],
      ["证据综合", "系统评价"],
      ["数据可视化", "准备论文图表"],
      ["离线评测", "评估检索系统"],
      ["贝叶斯建模", "估计后验"],
      ["集群计算", "分布式批处理"],
      ["实验设计", "设计对照实验"],
      ["科学写作", "修改论文叙事"],
      ["时间序列分析", "预测观测变化"],
      ["数据复现", "复跑论文结果"],
    ],
  },
  {
    lens: "casual",
    template: "card",
    name: "模拟周末兴趣局",
    topics: [
      ["手冲咖啡", "练习滤杯冲煮"],
      ["城市摄影", "街头拍照"],
      ["轻装徒步", "周末短线走山"],
      ["合奏排练", "小乐队配合"],
      ["烘焙面包", "试做发酵吐司"],
      ["科幻读书", "讨论未来题材小说"],
      ["桌游规则", "学习线下棋盘游戏"],
      ["飞盘接抛", "练习正反手传盘"],
      ["水彩速写", "户外颜料写生"],
      ["家庭园艺", "照料阳台盆栽"],
      ["胶片冲扫", "处理底片"],
      ["独立电影", "交流小众片单"],
    ],
  },
];

export const phases: readonly Phase[] = ["opening", "working", "closing"];
const hiddenTopics = ["深空拼装", "雾岛邮路", "蓝湖谱系", "折光远航", "星轨编年", "月湾沙盒"];
const commonTopics = ["现场交流", "周末交流", "组织活动", "协作分享"];
const examples = [
  "刚做完一次小练习",
  "整理过一份操作笔记",
  "最近在复盘一次尝试",
  "有时间一起做半小时",
];
const source = { kind: "user_edit" } as const;

export function randomSource(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function shortId(prefix: string, number: number, width: number): string {
  const alphabet = SHORT_ID_ALPHABET;
  let suffix = "";
  for (let i = 0; i < width; i += 1) {
    suffix = alphabet[number % alphabet.length] + suffix;
    number = Math.floor(number / alphabet.length);
  }
  return prefix + suffix;
}

const uuid = (id: number) => `40000000-0000-4000-8000-${String(id).padStart(12, "0")}`;

export function generate(seed = 4002026) {
  const random = randomSource(seed);
  const choose = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)]!;

  return settings.map((setting, eventIndex) => {
    const eventId = uuid(eventIndex + 1);
    const ids = Array.from({ length: 100 }, (_, i) => uuid(1000 * (eventIndex + 1) + i));
    const gold: Gold[] = [];
    const planted = new Map<
      number,
      { phase: Phase; topic: Topic; kind: PairKind; index: number }
    >();

    // Assign ground truth before generating distractors or running any ranking code.
    for (let i = 0; i < 36; i += 1) {
      const index = i % 12;
      const group = Math.floor(i / 12);
      const kind = (["complement", "interest", "blind"] as const)[group]!;
      const phase = phases[index % phases.length]!;
      const left = i * 2;
      const right = i * 2 + 1;
      const first = setting.topics[index]!;
      const second = setting.topics[(index + 5) % setting.topics.length]!;
      const interest = [`${first[0]}小组`, `${first[0]}小组`] as const;
      const hidden = [
        `${hiddenTopics[index % hiddenTopics.length]}${index < 6 ? "甲" : "乙"}`,
        "",
      ] as const;
      planted.set(left, {
        phase,
        topic: kind === "complement" ? second : kind === "interest" ? interest : hidden,
        kind,
        index,
      });
      planted.set(right, {
        phase,
        topic: kind === "complement" ? first : kind === "interest" ? interest : hidden,
        kind,
        index,
      });
      gold.push({ a: ids[left]!, b: ids[right]!, phase, kind });
    }

    const people = ids.map((id, index): Person => {
      const match = planted.get(index);
      const matchConsent = index < 92;
      const facts: FactInput[] = [];
      const add = (
        block: string,
        role: FactInput["role"],
        text: string,
        data: FactInput["data"],
        privateRank = false,
      ) => {
        const factId = shortId("f_", (eventIndex * 100 + index) * 16 + facts.length, 8);
        facts.push({
          id: factId,
          block,
          role,
          text,
          data,
          source,
          eventId,
          status: "confirmed",
          audience: privateRank ? "owner" : "event",
          aiUse: privateRank ? ["build", "match_rank"] : ["build", "match_rank", "match_cite"],
        });
      };
      const displayName = `合成参与者 ${eventIndex + 1}-${String(index + 1).padStart(3, "0")}`;
      const headline = `${setting.name}，${choose(examples)}`;
      add("cover", "identity", headline, { headline });
      const specialty =
        match?.kind === "complement"
          ? setting.topics[(match.index + (index % 2 === 0 ? 0 : 5)) % setting.topics.length]!
          : choose(setting.topics);
      add("offers", "offer", `能协助${specialty[0]}`, {
        title: specialty[0],
        description: choose(examples),
      });
      const hobby = match?.kind === "interest" ? match.topic[0] : choose(commonTopics);
      add("interests", "interest", `喜欢${hobby}`, { title: hobby, description: choose(examples) });
      if (index % 3 === 0) {
        add("offers", "offer", "可以协调小组活动", { title: choose(commonTopics) });
      }
      const active =
        index % 3 === 0
          ? phases.filter((phase) => phase !== (match?.phase === "closing" ? "working" : "closing"))
          : phases;
      for (const phase of active) {
        if (match?.phase === phase) {
          const title = match.kind === "complement" ? match.topic[1] : match.topic[0];
          add(
            "seeking",
            "seek",
            `想找能一起做${title}的人`,
            { title, phase },
            match.kind === "blind",
          );
        } else {
          const title = choose(setting.topics)[1];
          add("seeking", "seek", `想交流${title}`, { title, phase });
        }
      }
      if (index % 4 === 0) {
        facts.push({
          id: shortId("f_", (eventIndex * 100 + index) * 16 + facts.length, 8),
          block: "interests",
          role: "interest",
          text: "保留于画像编辑的未发布内容",
          data: { title: "未发布线索" },
          source,
          eventId,
          status: "draft",
          audience: "owner",
          aiUse: ["build"],
        });
      }
      const blocks = [...new Set(facts.map((fact) => fact.block))].map((type, i) => ({
        id: shortId("b_", i, 6),
        type,
        factIds: facts.filter((fact) => fact.block === type).map((fact) => fact.id),
      }));
      const profile = ProfileData.parse({
        schemaVersion: 2,
        owner: { displayName },
        scope: `event:${eventId}`,
        lens: setting.lens,
        layout: { template: setting.template, blocks },
        facts,
        meta: { publishedNo: 1 },
      });
      return {
        id,
        eventId,
        matchConsent,
        blindOptIn: match?.kind === "blind" || index % 5 === 0,
        profile,
      };
    });

    // Interleave paired users to keep ID and roster order from encoding relevance.
    for (let i = people.length - 1; i > 0; i -= 1) {
      const other = Math.floor(random() * (i + 1));
      [people[i], people[other]] = [people[other]!, people[i]!];
    }
    return { eventId, name: setting.name, topics: setting.topics, people, gold };
  });
}

export type Event = ReturnType<typeof generate>[number];
