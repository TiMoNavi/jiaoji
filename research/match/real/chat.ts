/**
 * 本机的找人对话（命令行）：说出你想找什么样的人，系统追问、推荐，并用你看得懂的话说明依据；
 * 之后可以接着说“换一个”“第 2 位我认识”“想多了解第 1 位”“再加一条：要在深圳”。任务 41。
 * 这是评测用的最小对话壳，不是产品界面；产品里由找人 Skill（任务 42）和 match.* 工具承担。
 *
 * 运行（交互）：
 *   MATCH_LOCAL_DIR=<路径> HACKATHON_DATA_DIR=<数据目录> \
 *   pnpm exec tsx --env-file=infra/.env research/match/real/chat.ts
 * 脚本（把每行当作你说的话，依次喂入，用于录示例）：加 --script <文件>
 * 看模型的思考过程：SHOW_THINKING=400（意图理解、需求推理会打印前 400 字）
 *
 * 全部用 deepseek-flash（用户指示：降本）；批量评估默认不开思考，EVAL_THINKING=1 可打开。
 * 数据是私有的真实黑客松报名，推荐理由里的摘录都是 TA 自己写的资料，请只在本机查看。
 * 写给用户的话只有两种来源：TA 自己写的原文摘录，或者模板；模型措辞要过核对，过不了就退回模板。
 */
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { InMemoryExposure } from "../../../apps/api/src/match/exposure";
import { find } from "../../../apps/api/src/match/pipeline";
import type { MatchModels } from "../../../apps/api/src/match/pipeline";
import { coverage, present, summaryLine } from "../../../apps/api/src/match/present";
import type { Presentation } from "../../../apps/api/src/match/present";
import { RecallIndex, hybridRecall } from "../../../apps/api/src/match/recall";
import { redactForModel } from "../../../apps/api/src/match/safety";
import type { Archetype, CardFact, MatchCard, Pick } from "../../../apps/api/src/match/types";
import { readConcepts } from "./concepts";
import { chat, extractJson, usageSummary } from "./llm";
import { loadReal } from "./load";
import { deepseekAnswer, deepseekModels, deepseekPresenter } from "./models";

const LIMIT = Number(process.env.RECALL_LIMIT ?? 50);
const { people } = await loadReal();
const cards = people.map((p) => p.card);
const byId = new Map(cards.map((c) => [c.userId, c]));
const base = deepseekModels();
const presenter = deepseekPresenter();
const recall = hybridRecall(cards, new RecallIndex(cards, await readConcepts()), { limit: LIMIT });
const ledger = new InMemoryExposure(0);

// ───────── 输入：交互或脚本 ─────────
const scriptIndex = process.argv.indexOf("--script");
const scripted =
  scriptIndex >= 0
    ? readFileSync(process.argv[scriptIndex + 1]!, "utf8")
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith("#"))
    : undefined;
const rl = scripted ? undefined : createInterface({ input: process.stdin, output: process.stdout });
async function readLine(prompt: string): Promise<string | undefined> {
  if (scripted) {
    const line = scripted.shift();
    if (line === undefined) return undefined;
    // 脚本里单独一个“-”表示这一问直接回车跳过
    if (line === "-") {
      console.info("\n你：（直接回车，跳过）");
      return undefined;
    }
    console.info(`\n你：${line}`);
    return line;
  }
  const line = (await rl!.question(prompt)).trim();
  return line || undefined;
}
const say = (text: string) => console.info(`\n助手：${text}`);

// ───────── 状态 ─────────
let asker: MatchCard | undefined;
let baseQuery = "";
const known = new Set<string>(); // 已认识：整场对话里都不再推荐
const skipped = new Set<string>(); // 本次需求里“换一个”的
type Shown = { userId: string; p: Presentation; pick: Pick; angle: Archetype };
let shown: Shown[] = [];
/** 更早的几轮里出现过的人：追问、比较时还要能指到他们 */
let earlier: Shown[] = [];
const remember = (list: Shown[]) => {
  const ids = new Set(list.map((x) => x.userId));
  earlier = [...list, ...earlier.filter((x) => !ids.has(x.userId))].slice(0, 12);
};
let turn = 0;

/** 让意图里带上排除名单，召回就不会再返回这些人 */
const models: MatchModels = {
  ...base,
  async understand(query) {
    const result = await base.understand(query);
    if (result.status !== "ok") return result;
    return {
      status: "ok",
      intent: { ...result.intent, exclude: [...known, ...skipped] },
    };
  },
};

const LEVEL_MARK = ["✗", "△", "○", "✓"] as const;

// ───────── 自我介绍 → 提问人资料 ─────────
async function buildAsker(intro: string): Promise<MatchCard | undefined> {
  const result = await chat({
    model: "deepseek-flash",
    thinking: false,
    maxTokens: 1500,
    label: "自我介绍",
    user: `把下面这段自我介绍拆成几条事实，只输出 JSON 数组：[{"role":"offer|interest|identity|style","text":"…"}]。
role：offer=会做什么/擅长什么；interest=兴趣爱好、关心的话题；identity=身份、背景（学校、专业、行业）；style=做事风格、性格。
只拆资料里写到的，不要补充；每条一句话，不超过 40 字。
<intro>${redactForModel(intro)}</intro>`,
  });
  const items = extractJson<{ role?: string; text?: string }[]>(result.content);
  const roles = new Set(["offer", "interest", "identity", "style"]);
  const facts: CardFact[] = items.flatMap((item, i) =>
    item.text && roles.has(String(item.role))
      ? [
          {
            id: `me_${i}`,
            role: item.role as CardFact["role"],
            block: "intro",
            text: String(item.text),
          },
        ]
      : [],
  );
  return facts.length > 0 ? { userId: "me", eventId: "real-bohack", facts } : undefined;
}

// ───────── 找人 ─────────
async function search(query: string) {
  for (let round = 0; round < 3; round += 1) {
    turn += 1;
    const result = await find({
      askerId: "me",
      ...(asker ? { asker } : {}),
      query,
      models,
      recall,
      ledger,
      now: turn,
      maxCandidates: LIMIT,
      random: Math.random,
    });
    if (result.status === "clarify") {
      say(result.question);
      const answer = await readLine("你：");
      if (!answer) return;
      query = `${query}\n（助手追问：${result.question}；我的回答：${answer}）`;
      baseQuery = query;
      continue;
    }
    if (result.picks.length === 0) {
      remember(shown);
      shown = [];
      say(
        asker
          ? "这场里暂时没有资料能对上，换个说法或者放宽一点条件试试？也可以告诉我你最看重 TA 哪一点。"
          : "这场里暂时没有资料能对上，换个说法试试。先介绍一下你自己的话，我还能帮你找志同道合和能互补的人。",
      );
      return;
    }
    const angles = new Map(result.angles.map((a) => [a.id, a]));
    const written = await Promise.all(
      result.picks.map(async (pick) => ({
        userId: pick.userId,
        pick,
        angle: angles.get(pick.angle)!,
        p: await present(presenter, {
          query,
          intent: result.intent,
          pick,
          angle: angles.get(pick.angle)!,
          card: byId.get(pick.userId)!,
          ...(asker ? { asker } : {}),
        }),
      })),
    );
    remember(shown);
    shown = written;
    say(summaryLine(shown.map((x) => ({ fit: x.pick.fit }))));
    for (const [i, x] of shown.entries()) {
      console.info(`\n${i + 1}. 【${x.angle.label}】${x.p.headline}`);
      // 模板文案的标题已经是这段原文，不重复；原文里的换行压成空格
      const quote = x.p.source === "model" ? x.p.evidence[0]?.quote : undefined;
      if (quote) console.info(`   依据：「${quote.replace(/\s+/g, " ")}」`);
      if (x.p.caveat) console.info(`   ${x.p.caveat}`);
      if (x.p.opener) console.info(`   可以这样开口：${x.p.opener}`);
    }
    console.info(
      "\n（想细问可以直接问：比如“第 2 位做过什么项目”“1 和 3 谁更适合”“刚才那位做 MR 的怎么样”；也可以说：换一个 / 第 N 位我认识 / 想认识第 N 位 / 再加一条条件）",
    );
    return;
  }
}

// ───────── 后续对话：路由 ─────────
type Route =
  | { action: "need"; text?: string }
  | { action: "refine"; text: string }
  | { action: "skip"; indexes?: number[] }
  | { action: "known"; indexes: number[] }
  | { action: "intro"; indexes: number[] }
  | { action: "more"; indexes: number[] }
  | { action: "ask"; indexes: number[]; earlier: number[] }
  | { action: "other" };

async function route(message: string): Promise<Route> {
  const result = await chat({
    model: "deepseek-flash",
    thinking: false,
    maxTokens: 400,
    label: "对话路由",
    user: `你是“找人”对话的路由器。当前展示了 ${shown.length} 位推荐（编号从 1 开始）。${
      earlier.length > 0
        ? `更早几轮出现过的人：\n${earlier.map((x, i) => `E${i + 1}：${x.angle.label}，${x.p.headline}`).join("\n")}\n`
        : ""
    }判断用户这句话要做什么，只输出 JSON：
{"action":"need|refine|skip|known|intro|more|ask|other","indexes":[当前编号],"earlier":[E 后面的数字],"text":"…"}
- need：提出一个新的找人需求（text 写原话）；
- refine：在当前需求上补充或改变条件（text 写补充的条件）；
- skip：觉得这些不合适、想换一批，或不要某几位（indexes 写不要的编号，没说就空）；
- known：说自己已经认识某几位（indexes）；
- intro：想认识某位（indexes）；
- more：想看某位自己写的原文（indexes）；
- ask：追问某位或某几位的其他方面、做比较、问“谁更适合”（indexes 写当前编号，指更早出现过的人用 earlier；没指明就都空，表示问当前这几位）；
- other：寒暄、感谢或无法归类。
<message>${redactForModel(message)}</message>`,
  });
  try {
    const r = extractJson<{
      action?: string;
      indexes?: unknown;
      earlier?: unknown;
      text?: string;
    }>(result.content);
    const indexes = Array.isArray(r.indexes)
      ? r.indexes.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= shown.length)
      : [];
    switch (r.action) {
      case "need":
        return { action: "need", text: r.text ?? message };
      case "refine":
        return { action: "refine", text: r.text ?? message };
      case "skip":
        return { action: "skip", indexes };
      case "known":
        return { action: "known", indexes };
      case "intro":
        return { action: "intro", indexes };
      case "more":
        return { action: "more", indexes };
      case "ask":
        return {
          action: "ask",
          indexes,
          earlier: Array.isArray(r.earlier)
            ? r.earlier
                .map(Number)
                .filter((n) => Number.isInteger(n) && n >= 1 && n <= earlier.length)
            : [],
        };
    }
  } catch {
    /* 当作无法归类 */
  }
  return { action: "other" };
}

const clip = (text: string, n = 160) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > n ? `${flat.slice(0, n)}…` : flat;
};

/** 追问：只依据 TA 们自己写的资料回答，再做一次事实核对；核对不过重写一次，还不行就老实给原文 */
async function answerAbout(question: string, targets: Shown[]): Promise<string> {
  const people = targets.map((t) => {
    const at = shown.indexOf(t);
    return {
      label: at >= 0 ? `第 ${at + 1} 位` : `更早出现的那位（${clip(t.p.headline, 24)}）`,
      card: byId.get(t.userId)!,
    };
  });
  const facts = people.flatMap((p) => p.card.facts);
  let feedback: string[] = [];
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const text = await deepseekAnswer({
        question,
        people,
        ...(asker ? { asker } : {}),
        feedback,
      });
      if (!text) continue;
      const draft = {
        headline: text,
        evidence: [],
        caveat: "",
        opener: "",
        fit: "partial",
        source: "model",
      } as Presentation;
      const unsupported =
        (await presenter.check?.(
          { asker } as Parameters<NonNullable<typeof presenter.check>>[0],
          draft,
          facts,
        )) ?? [];
      if (unsupported.length === 0) return text;
      feedback = unsupported;
    } catch {
      /* 重试一次 */
    }
  }
  const lines = people.flatMap((p) => [
    `${p.label}自己写的：`,
    ...p.card.facts
      .filter((f) => f.block !== "skills")
      .slice(0, 3)
      .map((f) => `  · ${clip(redactForModel(f.text), 160)}`),
  ]);
  return `这个我没法从资料里确认，下面是 TA 自己写的，你可以直接问 TA：\n${lines.join("\n")}`;
}

async function handle(message: string) {
  if (shown.length === 0 && !baseQuery) {
    baseQuery = message;
    return search(message);
  }
  const r = await route(message);
  const pickIndexes = (indexes: number[] | undefined) => (indexes ?? []).map((i) => shown[i - 1]!);
  switch (r.action) {
    case "need":
      skipped.clear();
      baseQuery = r.text ?? message;
      return search(baseQuery);
    case "refine":
      baseQuery = `${baseQuery}\n（补充条件：${r.text}）`;
      skipped.clear();
      return search(baseQuery);
    case "skip": {
      const targets = r.indexes && r.indexes.length > 0 ? pickIndexes(r.indexes) : shown;
      for (const t of targets) skipped.add(t.userId);
      say("好，换一批：");
      return search(baseQuery);
    }
    case "known": {
      for (const t of pickIndexes(r.indexes)) known.add(t.userId);
      say(
        r.indexes.length > 0
          ? "好，这几位以后不再推荐给你。再找一批："
          : "你认识的是哪几位？说编号就行。",
      );
      return r.indexes.length > 0 ? search(baseQuery) : undefined;
    }
    case "intro": {
      if (r.indexes.length === 0) return say("想认识哪几位？说编号就行。");
      const mine = asker?.facts.find((f) => f.role === "offer")?.text;
      return say(
        `好，第 ${r.indexes.join("、")} 位值得聊聊。想认识就在界面上点“想认识 TA”，对方本人确认后你们就能说上话${mine ? `；开场可以带上你自己的经历（比如“${clip(mine, 20)}”），再用上面那句话` : "，开场用上面那句话就行"}。联系方式不经过我，我也不会替你发请求。`,
      );
    }
    case "more": {
      if (r.indexes.length === 0) return say("想多了解哪一位？说编号就行。");
      for (const t of pickIndexes(r.indexes)) {
        const card = byId.get(t.userId)!;
        say(`第 ${shown.indexOf(t) + 1} 位，逐条对照和 TA 自己写的原文（节选）：`);
        for (const c of coverage(t.pick, t.angle)) {
          console.info(
            `   ${LEVEL_MARK[c.level]} ${c.text}${c.quote ? ` —「${c.quote}」` : c.level > 0 ? "（只沾边或自述）" : "（没写到）"}`,
          );
        }
        for (const f of card.facts.filter((f) => f.block !== "skills").slice(0, 3)) {
          console.info(
            `   ${f.role === "evidence" ? "做过" : f.role === "style" ? "自评关键词" : "擅长"}：${clip(redactForModel(f.text), 220)}`,
          );
        }
        console.info("   （✓ 具体、可核对　○ 写了内容　△ 只沾边或自述　✗ 没写到）");
      }
      return;
    }
    case "ask": {
      const named = [...pickIndexes(r.indexes), ...r.earlier.map((i) => earlier[i - 1]!)];
      const targets = named.length > 0 ? named : shown;
      if (targets.length === 0) return say("你想问哪一位？说编号就行。");
      return say(await answerAbout(message, targets));
    }
    default:
      return say("好的。想继续的话，可以细问这几位的情况、让我比较，或者直接说新的需求。");
  }
}

// ───────── 主循环 ─────────
say(
  "你好，说说你想在这场里找什么样的人。先用一两句话介绍下你自己（会什么、对什么感兴趣）更好，也可以直接回车跳过。",
);
const intro = await readLine("你：");
if (intro) {
  asker = await buildAsker(intro);
  say(
    asker
      ? `记下了：${asker.facts.map((f) => f.text).join("；")}。现在说说你想找什么样的人？`
      : "好，没有拆出什么信息，我们直接开始。你想找什么样的人？",
  );
} else {
  say("好，直接开始。你想找什么样的人？");
}
for (;;) {
  const line = await readLine("\n你：");
  if (!line) break;
  await handle(line);
}
rl?.close();
console.info(`\n（本次用量约 ${(usageSummary().total / 1000).toFixed(0)}K token）`);
