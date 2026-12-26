"use client";

/**
 * 开发预览：用虚构数据重放一轮“找人”对话，检查简卡、对话中间打开详情、对比表、我理解的需求、候选夹的样子。
 * 不连后端；真实对话里这些指令来自 SSE 的 ui.directive。
 */
import { useCallback, useState } from "react";
import type { PersonBrief, PersonDetail, ProfileData } from "@jiaoji/schema";
import { PeopleDirectiveView } from "@jiaoji/feature-discovery/directive-view";
import type { PeopleDirective } from "@jiaoji/feature-discovery/directive-view";

const id = (n: number) => `00000000-0000-4000-8000-0000000000a${n}`;
const page: ProfileData = {
  schemaVersion: 2,
  owner: {
    handle: "zhouyan",
    displayName: "周衍",
    avatar: { src: "/avatars/avatar-2.jpg", alt: "周衍" },
  },
  scope: "global",
  lens: "casual",
  layout: {
    template: "manual",
    theme: { name: "default", accent: "#6847e8", cover: "gradient" },
    blocks: [
      {
        id: "00000000-0000-4000-8000-000000000901",
        type: "cover",
        factIds: ["00000000-0000-4000-8000-000000000801"],
        props: { style: "gradient" },
        hidden: false,
        userLocked: false,
      },
      {
        id: "00000000-0000-4000-8000-000000000902",
        type: "about",
        factIds: ["00000000-0000-4000-8000-000000000802"],
        props: {},
        hidden: false,
        userLocked: false,
      },
    ],
  },
  facts: [
    {
      id: "00000000-0000-4000-8000-000000000801",
      role: "identity",
      block: "cover",
      text: "把算法落地到真实场景的计算机视觉工程师",
      data: { greeting: "你好，我是周衍", headline: "把算法落地到真实场景的计算机视觉工程师" },
      audience: "public",
      aiUse: ["build", "match_rank", "match_cite"],
      eventId: null,
      source: { kind: "user_edit" },
      status: "confirmed",
      rev: 1,
    },
    {
      id: "00000000-0000-4000-8000-000000000802",
      role: "interest",
      block: "about",
      text: "关注视觉算法、产品体验与摄影",
      data: {
        kind: "bio",
        text: "关注视觉算法、产品体验与摄影，喜欢把抽象问题做成真正能用的工具。",
      },
      audience: "public",
      aiUse: ["build", "match_rank", "match_cite"],
      eventId: null,
      source: { kind: "user_edit" },
      status: "confirmed",
      rev: 1,
    },
  ],
  meta: { publishedNo: 1, view: "anyone" },
};

function sample(name: string, number: number, headline: string, bio: string): ProfileData {
  return {
    ...page,
    owner: { displayName: name, avatar: { src: `/avatars/avatar-${number}.jpg`, alt: name } },
    facts: page.facts.map((f) =>
      f.block === "cover"
        ? { ...f, text: headline, data: { headline, greeting: "你好，我是" + name } }
        : { ...f, text: bio, data: { kind: "bio", text: bio } },
    ),
  };
}
const people: PersonBrief[] = [
  {
    id: id(1),
    name: "林夏",
    page: sample(
      "林夏",
      1,
      "做 MR 和空间计算",
      "我用 Unity 做空间交互，最近在试着把房间里的桌椅变成游戏里的道具。",
    ),
    tagline: "做 MR 和空间计算",
    tags: ["MR", "Unity"],
    angle: "同方向的强手",
    fit: "direct",
    reason: "做过获奖的 AI+MR 空间计算系统，和你同方向，实现能力已经被评委认可。",
    evidence: "全国一等奖（获奖作品：虚构的空间计算系统）",
    note: "有获奖记录；具体分工聊了才知道。",
    opener: "看到你做的空间计算系统，我也在做 MR 交互，想聊聊组队。",
  },
  {
    id: id(2),
    name: "周衍",
    handle: "zhouyan",
    page,
    tagline: "算法",
    tags: ["算法", "视觉"],
    angle: "补你缺的",
    fit: "direct",
    reason: "算法拿过全国奖项，正好补 MR 项目里的视觉算法这块。",
    evidence: "ICPC 全国邀请赛金奖，蓝桥杯全国二等奖",
    note: "奖项多；没写做过 MR，聊聊是否感兴趣。",
    opener: "我做 MR 前端，缺视觉算法，想听听你的想法。",
  },
  {
    id: id(3),
    name: "何晴",
    page: sample(
      "何晴",
      3,
      "产品设计与交互原型",
      "喜欢把模糊的想法做成交互原型，正在研究手势和声音怎么配合更自然。",
    ),
    tagline: "产品设计与交互原型",
    tags: ["设计"],
    angle: "补你缺的",
    fit: "partial",
    reason: "做过获奖作品的视觉和交互，能把演示做得好看。",
    note: "实力目前只是 TA 的自述。",
    opener: "我们的 MR 演示需要好看的交互，想请你看看。",
  },
];
const details: Record<string, PersonDetail> = Object.fromEntries(
  people.map((p) => [
    p.id,
    {
      brief: p,
      ...(p.page ? { page: p.page } : {}),
      facts: [
        {
          id: `${p.id}-1`,
          role: "offer",
          block: "我能做什么",
          text: `${p.tagline}，做过三个有获奖记录的作品。`,
        },
        {
          id: `${p.id}-2`,
          role: "evidence",
          block: "奖项与成果",
          text: p.evidence ?? "（没有写）",
        },
      ],
      coverage: [
        {
          text: "有可核对的获奖或成果",
          importance: "must",
          level: p.evidence ? 3 : 1,
          ...(p.evidence ? { quote: p.evidence } : {}),
        },
        { text: "技能能补上 MR 的短板", importance: "important", level: 2, quote: p.tagline ?? "" },
      ],
    } satisfies PersonDetail,
  ]),
);

type Message =
  | { role: "user"; text: string }
  | { role: "ai"; text: string }
  | { role: "choices"; options: string[] }
  | { role: "ui"; directive: PeopleDirective };

const OPTIONS = [
  "看第 1 位的详情",
  "比较第 1 位和第 2 位",
  "我理解的需求",
  "我想认识第 2 位",
  "我都选了谁",
];
const initial: Message[] = [
  { role: "user", text: "我擅长做 MR，想拿奖，想要强力的、技能能和我匹配的队友" },
  { role: "ai", text: "我给你挑了 3 位值得聊一聊的人，有的和你同方向、有的补你缺的那块：" },
  { role: "ui", directive: { directive_id: "d1", tool: "ui.show_people", args: { people } } },
  { role: "choices", options: OPTIONS },
];

const need = {
  run_id: "00000000-0000-4000-8000-0000000000d1",
  query: "我擅长做 MR，想拿奖，想要强力的、技能能和我匹配的队友",
  goal: "找强力的、技能能补上 MR 短板的队友一起拿奖",
  angles: [
    {
      id: "a1",
      label: "补你缺的",
      criteria: [
        { id: "c1", text: "有可核对的获奖或成果", importance: "must" as const },
        { id: "c2", text: "技能能补上 MR 的短板", importance: "important" as const },
        { id: "c3", text: "愿意周末一起做", importance: "nice" as const },
      ],
    },
  ],
};

export function PeoplePreview() {
  const [messages, setMessages] = useState<Message[]>(initial);
  const load = useCallback(async (personId: string) => {
    await new Promise((r) => setTimeout(r, 250));
    const detail = details[personId];
    if (!detail) throw new Error("找不到这个人，或你没有权限查看");
    return detail;
  }, []);
  const say = (text: string) => {
    setMessages((now) => {
      const next: Message[] = [...now, { role: "user", text }];
      const m = /第\s*(\d)\s*位/u.exec(text);
      const target = m ? people[Number(m[1]) - 1] : undefined;
      const uid = `u${now.length}`;
      if (text.includes("详情") && target) {
        next.push({
          role: "ui",
          directive: {
            directive_id: uid,
            tool: "ui.open_person",
            args: { person: target, focus: `${target.id}-2` },
          },
        });
      } else if (text.includes("比较")) {
        next.push({
          role: "ui",
          directive: {
            directive_id: uid,
            tool: "ui.compare_people",
            args: {
              focus: "能不能拿奖",
              people: [people[0]!, people[1]!],
              rows: [
                {
                  text: "有可核对的获奖或成果",
                  importance: "must",
                  cells: [
                    { level: 3, quote: "全国一等奖（获奖作品：虚构的空间计算系统）" },
                    { level: 3, quote: "ICPC 全国邀请赛金奖，蓝桥杯全国二等奖" },
                  ],
                },
                {
                  text: "技能能补上 MR 的短板",
                  importance: "important",
                  cells: [{ level: 1 }, { level: 2, quote: "算法" }],
                },
                { text: "愿意周末一起做", importance: "nice", cells: [null, null] },
              ],
            },
          },
        });
        next.push({
          role: "ai",
          text: "第 2 位的奖项更多，也补你缺的视觉算法；第 1 位和你同方向，沟通成本低。先聊谁你来定。",
        });
      } else if (text.includes("需求")) {
        next.push({
          role: "ui",
          directive: { directive_id: uid, tool: "ui.show_need", args: need },
        });
      } else if (text.includes("都选了谁")) {
        next.push({
          role: "ui",
          directive: {
            directive_id: uid,
            tool: "ui.show_shortlist",
            args: {
              people: [people[1]!],
              drafts: [
                {
                  draft_id: "00000000-0000-4000-8000-0000000000e1",
                  person_id: people[1]!.id,
                  note: "你好，我在做 MR 项目，想请教视觉算法……",
                },
              ],
            },
          },
        });
      } else if (text.startsWith("我想认识") && target) {
        next.push({
          role: "ai",
          text: `好，${target.name} 值得聊聊。草稿放在详情里了，你看看改改，满意就点“发送介绍请求”。`,
        });
        next.push({
          role: "ui",
          directive: {
            directive_id: uid,
            tool: "ui.open_person",
            args: {
              person: target,
              intro_draft: {
                draft_id: "00000000-0000-4000-8000-0000000000e1",
                note: "你好，我在做 MR 项目，看到你做过……想请教……",
              },
            },
          },
        });
      } else {
        next.push({ role: "ai", text: "（预览里只模拟这几个选项。）" });
      }
      return next;
    });
  };
  return (
    <main className="pp mx-auto flex max-w-6xl flex-col gap-4 p-4 md:p-8">
      <h1 className="font-heading text-xl font-medium">找人对话预览（虚构数据）</h1>
      {messages.map((message, index) => {
        if (message.role === "ui") {
          return (
            <PeopleDirectiveView key={index} directive={message.directive} say={say} load={load} />
          );
        }
        if (message.role === "choices") {
          return (
            <div key={index} className="pp-actions" role="group" aria-label="下一步">
              {message.options.map((option) => (
                <button key={option} type="button" className="pp-btn" onClick={() => say(option)}>
                  {option}
                </button>
              ))}
            </div>
          );
        }
        return (
          <p
            key={index}
            className={
              message.role === "user"
                ? "ml-auto max-w-[85%] rounded-2xl bg-primary px-4 py-2 text-primary-foreground"
                : "max-w-[85%] rounded-2xl bg-muted px-4 py-2"
            }
          >
            {message.text}
          </p>
        );
      })}
    </main>
  );
}
