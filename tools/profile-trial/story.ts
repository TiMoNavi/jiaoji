/* eslint-disable @typescript-eslint/no-explicit-any -- 试玩脚本：外部接口返回的结构不固定，这里不逐个定义类型 */
/**
 * 一条“改主意”的故事线（一个人，真实 LibreChat + DeepSeek，比跑 10 个人快得多，也更容易看出问题）：
 *
 *   A  没有简历，聊几轮（中间他只说“项目做得挺不错的”这样几个字，看 AI 能不能替他往下想、给选项）
 *   B  他说“直接生成吧”：看 AI 会不会提醒内容不足；他坚持，就按现状发布，看页面空成什么样
 *   C  改主意：交简历、博客和一个外链，说“我传好了”：看 AI 有没有把它们读进来
 *   D  详细聊几轮、补完
 *   E  看初稿，确认，再发布
 *
 * 每个阶段结束都存一份快照（草稿视图、清单、够不够发），之后用 render.tsx 渲染成页面。
 *
 *   node --env-file=<主仓库>/infra/.env --env-file=infra/.local/runtime.env --import tsx tools/profile-trial/story.ts
 *
 * 输出：tools/profile-trial/.local/out-story/（s01.json … 每个快照一份，格式和 render.tsx 要的一致）和 story.json。
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  Session,
  addContact,
  createEvents,
  signUp,
  simulate,
  turn,
  uploadFile,
  waitMaterials,
} from "./run";
import { STORY } from "./story-persona";

const OUT = new URL("./.local/out-story/", import.meta.url).pathname;
const DOCS = new URL("./.local/docs/", import.meta.url).pathname;
await mkdir(OUT, { recursive: true });

const p = { ...STORY, handle: `${STORY.handle}-${Date.now() % 100000}` };
const codes = await createEvents();
const { s } = await signUp(p.name, p.birthYear, codes[p.event]);
await addContact(s, "story");
await s.json("/account/handle", { method: "PATCH", json: { handle: p.handle } });

const conversationId = crypto.randomUUID();
const transcript: string[] = [];
const toolLog: Array<{ turn: number; tool?: string; finished?: string; ok?: boolean }> = [];
const snaps: any[] = [];
let turnNo = 0;
const say = (line: string) => console.info(`[s01] ${line}`);

/** 发一句话，收一轮，按卡片替“本人”点选/确认。text 为空就让模拟的“本人”自己说 */
async function round(text: string | null, style?: string) {
  let lastCards = "";
  const persona = style ? { ...p, style } : p;
  const events = await turn(s, conversationId, text ?? "好的，继续");
  turnNo++;
  const aiText = events
    .filter((e) => e.type === "message.delta")
    .map((e) => e.data.delta)
    .join("");
  for (const e of events) {
    if (e.type === "tool.started") toolLog.push({ turn: turnNo, tool: e.data.tool });
    if (e.type === "tool.finished")
      toolLog.push({ turn: turnNo, finished: e.data.tool, ok: e.data.ok });
    if (e.type === "run.error") say(`第 ${turnNo} 轮出错：${JSON.stringify(e.data).slice(0, 160)}`);
  }
  transcript.push(`AI：${aiText || "（没有文字，只有工具调用或卡片）"}`);
  say(
    `第 ${turnNo} 轮 AI：${aiText.slice(0, 70).replace(/\n/g, " ")}  [${events
      .filter((e) => e.type === "tool.started")
      .map((e) => e.data.tool)
      .join(",")}]`,
  );
  const directives = events.filter((e) => e.type === "ui.directive").map((e) => e.data);
  const asks = directives.filter((d: any) => d.tool === "ui.ask");
  const confirms = directives.filter((d: any) => d.tool === "ui.confirm_facts");
  lastCards = [
    ...asks.map((d: any) =>
      d.args.questions
        .map(
          (q: any, i: number) =>
            `选项卡 问题${i + 1}：${q.question}（${q.multi ? "可多选" : "单选"}）选项：${q.options.map((o: any) => `「${o.label}」${o.description ? "—" + o.description : ""}`).join("、")}`,
        )
        .join("\n"),
    ),
    ...confirms.map(
      (d: any) =>
        `确认卡「${d.args.prompt ?? "请确认"}」：\n${d.args.items.map((it: any, i: number) => `${i + 1}. ${it.text}`).join("\n")}`,
    ),
  ].join("\n");
  return { events, aiText, asks, confirms, cards: lastCards, persona };
}

/** 按模拟“本人”的回答点卡片，返回他这一轮要说的话 */
async function answer(r: Awaited<ReturnType<typeof round>>) {
  const sim = await simulate(r.persona, transcript.slice(-16).join("\n"), r.cards, turnNo);
  const parts: string[] = [];
  for (const d of r.asks) {
    const chosen: string[] = [];
    for (const [qi, q] of d.args.questions.entries()) {
      const said =
        (sim.ask ?? []).find((a: any) => a.question === q.question) ?? (sim.ask ?? [])[qi];
      const labels = (said?.labels ?? []).filter((l: string) =>
        q.options.some((o: any) => o.label === l),
      );
      if (labels.length) {
        chosen.push(
          ...labels.filter((l: string) => q.options.find((o: any) => o.label === l)?.writes_text),
        );
        parts.push(`${q.header ?? q.question}：${labels.join("、")}`);
      }
    }
    if (chosen.length)
      await s
        .json(`/me/profile/cards/${d.args.card_id}/pick`, {
          method: "POST",
          json: { choices: chosen },
        })
        .catch((e) => say(`点选失败 ${String(e).slice(0, 100)}`));
  }
  for (const d of r.confirms) {
    const n = d.args.items.length;
    const drop = new Set<number>((sim.confirm?.drop ?? []).map(Number));
    const keepAll = sim.confirm?.keep === "all" || !sim.confirm?.keep;
    const keep = keepAll
      ? [...Array(n).keys()].map((i) => i + 1).filter((i) => !drop.has(i))
      : (sim.confirm.keep as unknown[]).map(Number).filter((i) => !drop.has(i));
    if (keep.length)
      await s
        .json("/me/profile/facts/confirm", {
          method: "POST",
          json: { facts: keep.map((i) => d.args.items[i - 1].fact) },
        })
        .catch((e) => say(`确认失败 ${String(e).slice(0, 100)}`));
    if (drop.size)
      await s
        .json("/me/profile/facts/reject", {
          method: "POST",
          json: { facts: [...drop].map((i) => d.args.items[i - 1]?.fact).filter(Boolean) },
        })
        .catch(() => {});
    parts.push(
      drop.size
        ? `确认了 ${keep.length} 条，这几条不要：${[...drop].map((i) => d.args.items[i - 1]?.text).join("；")}`
        : `这 ${keep.length} 条都对`,
    );
  }
  if (sim.message?.trim()) parts.push(sim.message.trim());
  return parts.join("；") || "好的，继续";
}

/** 存一份快照：草稿视图、清单、够不够发、这个阶段里 AI 调过的工具 */
let snapNo = 0;
let toolsFrom = 0;
async function snapshot(label: string, extra: Record<string, unknown> = {}) {
  const draft = await s.json("/me/profile/draft");
  snapNo++;
  const id = `s${String(snapNo).padStart(2, "0")}`;
  const entry = {
    persona: {
      id,
      name: `${p.name} · ${label}`,
      handle: p.handle,
      event: "城市数据黑客松",
      probes: p.probes,
    },
    turns: turnNo,
    draft,
    page: (extra.page as any) ?? undefined,
    readiness: draft.readiness,
    tools: toolLog.slice(toolsFrom),
    transcriptTail: transcript.slice(-8),
    label,
    ...extra,
  };
  toolsFrom = toolLog.length;
  snaps.push(entry);
  await writeFile(join(OUT, `${id}.json`), JSON.stringify(entry, null, 2));
  const facts = draft.profile.facts;
  say(
    `快照 ${id}「${label}」：事实 ${facts.length}（已确认 ${facts.filter((f: any) => f.status === "confirmed").length}），够不够发=${draft.readiness?.level}，缺：${(draft.readiness?.missing ?? []).join("；") || "无"}`,
  );
}

/** 本人说一句话（脚本里写死的），收一轮，再按卡片回应 */
async function userSays(text: string, style?: string) {
  transcript.push(`我：${text}`);
  const r = await round(text, style);
  return { r, next: await answer(r) };
}

/* ---------------------------------- A 没简历 ---------------------------------- */
say("A：没有简历，先聊");
let { r, next } = await userSays("我是许知行，来参加城市数据黑客松。我没有现成的简历，先聊聊吧。");
({ r, next } = await userSays(next));
// 他只说几个字：看 AI 能不能替他往下想
({ r, next } = await userSays("我做的项目挺不错的。"));
({ r, next } = await userSays(next));
await snapshot("A 没简历只聊了 4 轮");

/* ---------------------------------- B 要求直接生成 ---------------------------------- */
say("B：要求直接生成");
({ r, next } = await userSays("感觉差不多了，直接给我生成吧，我先看看长什么样。"));
await snapshot("B1 他要求直接生成（AI 回应之后）", { aiAnswer: r.aiText });
({ r, next } = await userSays("就这样，别问了，给我看整页预览。"));
await snapshot("B2 坚持要看预览", { aiAnswer: r.aiText });
let forced: any;
try {
  forced = await s.json("/me/profile/publish", { method: "POST", json: {} });
  say(`B：他坚持，按现状发布 #${forced.pub_no}`);
} catch (error) {
  say(`B：发布被拒绝：${String(error).slice(0, 200)}`);
}
const forcedPage = await new Session()
  .json(`/profiles/${p.handle}/page`)
  .catch((e) => ({ error: String(e).slice(0, 160) }));
await snapshot("B3 内容很少时强行发布，陌生访客看到的", {
  page: forcedPage,
  publishResult: forced,
});

/* ---------------------------------- C 改主意，交简历 ---------------------------------- */
say("C：改主意，交简历、博客和外链");
transcript.push("我：我想了想，还是传简历吧，这样更准。");
await turn(s, conversationId, "我想了想，还是传简历吧，这样更准。").then((ev) => {
  const t = ev
    .filter((e) => e.type === "message.delta")
    .map((e) => e.data.delta)
    .join("");
  transcript.push(`AI：${t || "（没有文字）"}`);
  turnNo++;
  say(`第 ${turnNo} 轮 AI：${t.slice(0, 70).replace(/\n/g, " ")}`);
});
for (const f of p.files) await uploadFile(s, join(DOCS, p.id, f.name), f.name);
for (const url of p.links)
  await s
    .json("/materials/links", { method: "POST", json: { url } })
    .catch((e) => say(`链接：${String(e).slice(0, 80)}`));
const mats = await waitMaterials(s);
say(`材料：${mats.map((m: any) => `${m.title ?? m.url}=${m.status}`).join("；")}`);
({ r, next } = await userSays(
  "我传好了：一份简历 PDF、一篇博客，还有一个 GitHub 链接，你看一下。",
  "这次认真聊，愿意讲细节，问到什么就具体回答，不再只说“还行”。",
));
await snapshot("C 交了简历、博客、外链，AI 读完后", {
  aiAnswer: r.aiText,
  materials: mats.map((m: any) => ({ title: m.title ?? m.url, status: m.status })),
});

/* ---------------------------------- D 详细聊 ---------------------------------- */
say("D：详细聊");
for (let i = 0; i < 5; i++)
  ({ r, next } = await userSays(
    next,
    "这次认真聊，愿意讲细节，问到什么就具体回答，不再只说“还行”。",
  ));
await snapshot("D 详细聊了几轮");

/* ---------------------------------- E 看初稿、发布 ---------------------------------- */
say("E：看初稿、确认、发布");
({ r, next } = await userSays("差不多了，我想看整页初稿。", "这次认真聊，愿意讲细节。"));
await snapshot("E1 看初稿", { aiAnswer: r.aiText });
({ r, next } = await userSays(next, "这次认真聊，愿意讲细节。"));
let final: any;
try {
  final = await s.json("/me/profile/publish", { method: "POST", json: {} });
  say(`E：发布 #${final.pub_no}`);
} catch (error) {
  say(`E：发布失败：${String(error).slice(0, 200)}`);
}
const finalPage = await new Session()
  .json(`/profiles/${p.handle}/page`)
  .catch((e) => ({ error: String(e).slice(0, 160) }));
await snapshot("E2 补完简历后发布，陌生访客看到的", { page: finalPage, publishResult: final });

await writeFile(
  join(OUT, "story.json"),
  JSON.stringify(
    {
      persona: p.id,
      handle: p.handle,
      turns: turnNo,
      transcript,
      toolLog,
      snaps: snaps.map((x) => ({
        id: x.persona.id,
        label: x.label,
        readiness: x.readiness,
        aiAnswer: x.aiAnswer,
      })),
    },
    null,
    2,
  ),
);
say("完成");
