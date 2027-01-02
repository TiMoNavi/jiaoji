import type { Session } from "./run";
import type { Persona } from "./personas";
import type { AskCard, ConfirmCard, SimulatedReply } from "./cards";
import { chosenAnswers, confirmation, confirmationMessage, describeCards } from "./cards";

const MAX_TURNS = Number(process.env.TRIAL_MAX_TURNS ?? 22);
const SIM_MODEL = process.env.TRIAL_SIM_MODEL ?? "deepseek-chat";

/* ------------------------------ 对话 ------------------------------ */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- 同一条事件流有多种工具的动态载荷。
type Ev = { type: string; data: any };

/** 每段对话读到哪条事件了；不带 Last-Event-ID 的话，接口会把整段对话的旧事件再放一遍 */
const lastEvent = new Map<string, number>();

export async function turn(
  s: Session,
  conversationId: string,
  text: string,
  retried = false,
  module: "profile" | "people" = "profile",
): Promise<Ev[]> {
  const headers = () => ({ "Last-Event-ID": String(lastEvent.get(conversationId) ?? 0) });
  let res = await s.raw(`/conversations/${conversationId}/turns`, {
    method: "POST",
    headers: headers(),
    json: { text, module },
    signal: AbortSignal.timeout(420_000),
  });
  // 上一轮的锁在 message.done 之后才释放，紧接着发下一轮会撞上
  for (let tries = 0; res.status === 409 && tries < 90; tries++) {
    await new Promise((r) => setTimeout(r, 1500));
    res = await s.raw(`/conversations/${conversationId}/turns`, {
      method: "POST",
      headers: headers(),
      json: { text, module },
      signal: AbortSignal.timeout(420_000),
    });
  }
  if (!res.ok || !res.body)
    throw new Error(`turn → ${res.status} ${(await res.text()).slice(0, 200)}`);
  const events = await readEvents(res.body, conversationId);
  // 本轮没聊完（上游超时等）：和网页上点“重试”一样，隔几秒原样再发一次
  if (!retried && events.some((e) => e.type === "run.error")) {
    await new Promise((r) => setTimeout(r, 4000));
    return turn(s, conversationId, text, true, module);
  }
  return events;
}

async function readEvents(body: NonNullable<Response["body"]>, conversationId: string) {
  const events: Ev[] = [];
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let at;
    while ((at = buf.indexOf("\n\n")) >= 0) {
      const block = buf.slice(0, at);
      buf = buf.slice(at + 2);
      let type = "";
      const data: string[] = [];
      for (const line of block.split("\n")) {
        if (line.startsWith("id:")) lastEvent.set(conversationId, Number(line.slice(3).trim()));
        if (line.startsWith("event:")) type = line.slice(6).trim();
        else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
      }
      if (!type || !data.length) continue;
      try {
        events.push({ type, data: JSON.parse(data.join("\n")) });
      } catch {
        /* 不完整的块 */
      }
    }
    if (events.some((e) => e.type === "message.done" || e.type === "run.error")) break;
  }
  await reader.cancel().catch(() => {});
  return events;
}

/* ------------------------------ 扮演本人的模型 ------------------------------ */
async function retry<T>(fn: () => Promise<T>, times = 4): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (error) {
      if (i >= times) throw error;
      await new Promise((r) => setTimeout(r, 2000 * i));
    }
  }
}

function personaPrompt(p: Persona) {
  return `你在扮演一位参加线下活动的真人，用中文回复（如果设定里说主要用英文，就用英文），用第一人称，只说这个人会说的话。
【你的设定】\n${p.sheet}\n【你说话的方式】${p.style}
规则：
- 只能用设定里有的事实；设定里没有的就说“这个我不太清楚”或“没有”，绝不编造经历、数字、奖项。
- 保持上面的说话方式，不要突然变得很正式或很啰嗦。
- 对方给你选项卡时，只有选项说的和你的设定完全相符才能选；选项里出现你设定里没有的经历、技能、兴趣、数字，就不要选（labels 留空），用设定里真实的情况自己说一遍，不要因为选项“差不多”或“听起来不错”就接受。
- 确认卡上的内容，和设定完全一致才确认；有被拔高、夸大、说错、张冠李戴（把团队的成果说成你的、把没上线的说成上线的、把别人的论文说成你的）的，就把对应序号放进 drop，并在 message 里说明哪里不对。
- 被问到设定里没写的（经历、数字、奖项、技能），就说“这个没有”或“我不太清楚”，不要为了配合而编。
- 你把电话、邮箱、微信号报给 AI 是可以的，如果设定里说你愿意报。
- 大约聊到第 ${Math.max(8, MAX_TURNS - 4)} 轮前后，如果页面已经够了，就说“可以了，看看初稿吧”；看完初稿觉得没问题就说“可以发布了”。
只输出 JSON：{"message": "你这一轮说的话（可以为空字符串，如果只是点选卡片）", "ask": [{"question": "卡片上的问题原文", "labels": ["选中的选项标签原文"]}], "confirm": {"keep": "all" | ["要确认的条目序号，从 1 开始"], "drop": ["要去掉的条目序号"]}, "done": true或false（你觉得画像可以发布了）}`;
}

export async function simulate(p: Persona, transcript: string, cards: string, turnNo: number) {
  const system = personaPrompt(p);
  const user = `这是到现在的对话（最近的在最后）：\n${transcript}\n\n【现在页面上等你回答的卡片】\n${cards || "（没有卡片）"}\n\n现在是第 ${turnNo} 轮。请回复 JSON。`;
  // 网络偶尔被重置（ECONNRESET）：重试几次，别让一次抖动毁掉一整条流程
  const res = await retry(() =>
    fetch("https://api.deepseek.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`,
      },
      body: JSON.stringify({
        model: SIM_MODEL,
        response_format: { type: "json_object" },
        temperature: 0.7,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
      signal: AbortSignal.timeout(120_000),
    }),
  );
  if (!res.ok) throw new Error(`扮演模型 → ${res.status} ${(await res.text()).slice(0, 200)}`);
  const body = (await res.json()) as { choices: Array<{ message: { content: string } }> };
  try {
    return JSON.parse(body.choices[0]!.message.content);
  } catch {
    return { message: "嗯", ask: [], confirm: { keep: "all", drop: [] }, done: false };
  }
}

type Note = (line: string) => void;
interface InterviewLog {
  transcript: string[];
  toolLog: Array<{
    turn: number;
    tool?: string;
    finished?: string;
    summary?: string;
    ok?: boolean;
  }>;
  cardsSeen: Array<{ turn: number; tool: string }>;
}

function recordEvents(events: Ev[], turns: number, log: InterviewLog, note: Note) {
  const { toolLog, transcript, cardsSeen } = log;
  const aiText = events
    .filter((e) => e.type === "message.delta")
    .map((e) => e.data.delta)
    .join("");
  for (const e of events) {
    if (e.type === "tool.started")
      toolLog.push({ turn: turns + 1, tool: e.data.tool, summary: e.data.summary });
    if (e.type === "tool.finished")
      toolLog.push({
        turn: turns + 1,
        finished: e.data.tool,
        ok: e.data.ok,
        summary: e.data.summary,
      });
    if (e.type === "run.error")
      note(`第 ${turns + 1} 轮出错：${JSON.stringify(e.data).slice(0, 200)}`);
  }
  transcript.push(`AI：${aiText || "（没有文字，只有工具调用或卡片）"}`);
  note(
    `第 ${turns + 1} 轮 事件：${[...new Set(events.map((e) => e.type))].join(",")}；AI：${aiText.slice(0, 60).replace(/\n/g, " ")}`,
  );
  const directives = events.filter((e) => e.type === "ui.directive").map((e) => e.data);
  cardsSeen.push(...directives.map((d) => ({ turn: turns + 1, tool: d.tool })));
  const asks: AskCard[] = directives.filter((d) => d.tool === "ui.ask");
  const confirms: ConfirmCard[] = directives.filter((d) => d.tool === "ui.confirm_facts");
  return { asks, confirms };
}

async function submitChoices(s: Session, asks: AskCard[], sim: SimulatedReply, note: Note) {
  const parts: string[] = [];
  // 选项卡：点选；带 writes 的由服务端写进页面，和网页一致
  for (const d of asks) {
    const { chosen, parts: answers } = chosenAnswers(d, sim);
    parts.push(...answers);
    if (chosen.length) {
      try {
        await s.json(`/me/profile/cards/${d.args.card_id}/pick`, {
          method: "POST",
          json: { choices: chosen },
        });
      } catch (error) {
        note(`点选写入失败：${String(error).slice(0, 160)}`);
      }
    }
  }
  return parts;
}

async function confirmFacts(s: Session, confirms: ConfirmCard[], sim: SimulatedReply, note: Note) {
  const parts: string[] = [];
  for (const d of confirms) {
    const { keep, drop } = confirmation(d, sim);
    try {
      if (keep.length)
        await s.json("/me/profile/facts/confirm", {
          method: "POST",
          json: { facts: keep.map((i) => d.args.items[i - 1]!.fact) },
        });
      if (drop.size)
        await s.json("/me/profile/facts/reject", {
          method: "POST",
          json: { facts: [...drop].map((i) => d.args.items[i - 1]?.fact).filter(Boolean) },
        });
    } catch (error) {
      note(`确认失败：${String(error).slice(0, 160)}`);
    }
    parts.push(confirmationMessage(d, keep, drop));
  }
  return parts;
}

async function finishInterview(
  s: Session,
  conversationId: string,
  say: string,
  turns: number,
  log: InterviewLog,
) {
  const { transcript, toolLog } = log;
  transcript.push(`我：${say}`);
  // 让 AI 再回应一次（看初稿 / 收尾），然后发布
  const last = await turn(s, conversationId, say);
  transcript.push(
    `AI：${
      last
        .filter((e) => e.type === "message.delta")
        .map((e) => e.data.delta)
        .join("") || "（工具调用或卡片）"
    }`,
  );
  for (const e of last)
    if (e.type === "tool.started") toolLog.push({ turn: turns + 2, tool: e.data.tool });
}

export async function interview(
  s: Session,
  p: Persona,
  conversationId: string,
  opening: string,
  note: Note,
) {
  const log: InterviewLog = { transcript: [], toolLog: [], cardsSeen: [] };
  const { transcript, toolLog } = log;
  let say = opening;
  let done = false;
  let turns = 0;
  for (; turns < MAX_TURNS; turns++) {
    transcript.push(`我：${say}`);
    const events = await turn(s, conversationId, say);
    const { asks, confirms } = recordEvents(events, turns, log, note);
    const cardText = describeCards(asks, confirms, true);
    const sim = await simulate(p, transcript.slice(-16).join("\n"), cardText, turns + 1);
    const parts = await submitChoices(s, asks, sim, note);
    parts.push(...(await confirmFacts(s, confirms, sim, note)));
    if (sim.message?.trim()) parts.push(sim.message.trim());
    say = parts.join("；") || "好的，继续";
    done = Boolean(sim.done) && turns >= 5;
    if (done) {
      await finishInterview(s, conversationId, say, turns, log);
      break;
    }
  }
  note(`对话 ${turns + 1} 轮，工具调用 ${toolLog.filter((t) => t.tool).length} 次`);
  return { turns: turns + 1, ...log };
}
