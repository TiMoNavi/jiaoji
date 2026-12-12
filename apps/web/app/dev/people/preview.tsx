"use client";

/**
 * 开发预览：用虚构数据重放一轮“找人”对话，检查简卡、选择题、对话中间打开详情的样子。
 * 不连后端；真实对话里这些指令来自 SSE 的 ui.directive。
 */
import { useCallback, useState } from "react";
import type { PersonBrief, PersonDetail, UiDirective } from "@jiaoji/schema";
import { PeopleDirectiveView } from "../../../src/modules/people/directive-view";

const id = (n: number) => `00000000-0000-4000-8000-0000000000a${n}`;
const people: PersonBrief[] = [
  {
    id: id(1),
    name: "林夏",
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
  | {
      role: "ui";
      directive: UiDirective & { tool: "ui.show_people" | "ui.open_person" | "ui.ask_choice" };
    };

const initial: Message[] = [
  { role: "user", text: "我擅长做 MR，想拿奖，想要强力的、技能能和我匹配的队友" },
  { role: "ai", text: "我给你挑了 3 位值得聊一聊的人，有的和你同方向、有的补你缺的那块：" },
  { role: "ui", directive: { directive_id: "d1", tool: "ui.show_people", args: { people } } },
  {
    role: "ui",
    directive: {
      directive_id: "d2",
      tool: "ui.ask_choice",
      args: {
        question: "接下来想怎么做？",
        options: [
          { label: "看第 1 位的详情" },
          { label: "比较第 1 位和第 2 位" },
          { label: "换一批" },
          { label: "再加一个条件" },
        ],
        multi: false,
        allow_other: true,
      },
    },
  },
];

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
      if (text.includes("详情") && target) {
        next.push({
          role: "ui",
          directive: {
            directive_id: `o${now.length}`,
            tool: "ui.open_person",
            args: { person: target, focus: `${target.id}-2` },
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
            directive_id: `i${now.length}`,
            tool: "ui.open_person",
            args: {
              person: target,
              intro_draft: { draft_id: "x", note: "你好，我在做 MR 项目，看到你做过……想请教……" },
            },
          },
        });
      } else {
        next.push({ role: "ai", text: "（预览里只模拟“看详情”和“我想认识”。）" });
      }
      return next;
    });
  };
  const lastChoice = messages.findLastIndex(
    (m) => m.role === "ui" && m.directive.tool === "ui.ask_choice",
  );
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 p-4 md:p-8">
      <h1 className="font-heading text-xl font-medium">找人对话预览（虚构数据）</h1>
      {messages.map((message, index) =>
        message.role === "ui" ? (
          <PeopleDirectiveView
            key={index}
            directive={message.directive}
            say={say}
            load={load}
            {...(message.directive.tool === "ui.ask_choice" && index < lastChoice
              ? { answered: "（已回答）" }
              : {})}
          />
        ) : (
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
        ),
      )}
    </main>
  );
}
