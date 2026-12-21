/* eslint-disable @typescript-eslint/no-explicit-any -- 试玩脚本：外部接口返回的结构不固定，这里不逐个定义类型 */
/**
 * 画像联调试跑的驱动：每个虚构参与者走一遍真实链路——
 * 注册、加入活动、传文件和链接 → 经 API → 真实 LibreChat + DeepSeek 访谈 → 按卡片点选和确认 → 发布 → 取回画像。
 * “本人”由另一个模型扮演（只知道 persona.sheet），点击卡片的方式和网页一致（调同样的接口）。
 *
 *   node --env-file=<主仓库>/infra/.env --env-file=infra/.local/runtime.env --import tsx tools/profile-trial/run.ts [p01 p02 ...]
 *
 * 输出在 tools/profile-trial/.local/out/（已忽略，不进仓库）。
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { EVENTS, PERSONAS } from "./personas";
import type { Persona } from "./personas";

const API = process.env.TRIAL_API ?? "http://127.0.0.1:4000/api";
const ORIGIN = process.env.AUTH_PUBLIC_ORIGIN ?? "http://localhost:3000";
const OUT = new URL("./.local/out/", import.meta.url).pathname;
const DOCS = new URL("./.local/docs/", import.meta.url).pathname;
const MAX_TURNS = Number(process.env.TRIAL_MAX_TURNS ?? 22);
const CONCURRENCY = Number(process.env.TRIAL_CONCURRENCY ?? 3);
const SIM_MODEL = process.env.TRIAL_SIM_MODEL ?? "deepseek-chat";

/* ------------------------------ 带 Cookie 的请求 ------------------------------ */
export class Session {
  jar = new Map<string, string>();
  async raw(path: string, init: RequestInit & { json?: unknown } = {}) {
    const headers = new Headers(init.headers);
    if (this.jar.size) headers.set("Cookie", [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "));
    headers.set("Origin", ORIGIN);
    let body = init.body;
    if (init.json !== undefined) {
      headers.set("Content-Type", "application/json");
      body = JSON.stringify(init.json);
    }
    const res = await fetch(path.startsWith("http") ? path : API + path, {
      ...init,
      headers,
      body,
      redirect: "manual",
    });
    for (const line of res.headers.getSetCookie?.() ?? []) {
      const [pair] = line.split(";");
      const at = pair!.indexOf("=");
      const name = pair!.slice(0, at);
      const value = pair!.slice(at + 1);
      if (/max-age=0/i.test(line) || value === "") this.jar.delete(name);
      else this.jar.set(name, value);
    }
    return res;
  }
  async json<T = any>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
    const res = await this.raw(path, init);
    const text = await res.text();
    if (!res.ok)
      throw new Error(`${init.method ?? "GET"} ${path} → ${res.status} ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : (undefined as T);
  }
}

const RUN = String(Date.now() % 1000000);
export async function signUp(name: string, birthYear: number, invite?: string) {
  const s = new Session();
  await s.raw("/auth/login?return_to=/");
  await s.raw(`/auth/callback?as=${encodeURIComponent(`${name}-${RUN}`)}`);
  const account = await s.json("/auth/register", {
    method: "POST",
    json: {
      display_name: name,
      birth_year: birthYear,
      privacy_version: "local",
      terms_version: "local",
      ...(invite ? { invite_code: invite } : {}),
    },
  });
  return { s, account };
}

/**
 * 入场时联系方式是必填的（建议微信）：和网页一样，直接存到本人的联系方式面板（同场可见），不经过 AI。
 * 试跑用的都是明显的假值：微信号 demo_ 开头，手机号 138-0000-0000。
 */
export async function addContact(s: Session, who: string, phone = false) {
  await s.json("/me/contacts", {
    method: "POST",
    json: {
      kind: "wechat_id",
      value: `demo_${who}`.replace(/[^\w-]/g, "_").slice(0, 20),
      label: "",
      audience: "event",
    },
  });
  if (phone)
    await s.json("/me/contacts", {
      method: "POST",
      json: { kind: "phone", value: "138-0000-0000", label: "", audience: "event" },
    });
}

/* ------------------------------ 活动 ------------------------------ */
export async function createEvents() {
  const { s } = await signUp("试跑主办方", 1985);
  const codes: string[] = [];
  const start = new Date(Date.now() + 14 * 86400_000);
  for (const e of EVENTS) {
    const made = await s.json("/events", {
      method: "POST",
      json: {
        title: e.title,
        subtitle: e.subtitle,
        description: e.description,
        keywords: [...e.keywords],
        location: e.location,
        organizer_name: "试跑主办方",
        starts_at: start.toISOString(),
        ends_at: new Date(start.getTime() + 8 * 3600_000).toISOString(),
        kind: e.kind,
        audience: e.audience,
        join_policy: "open",
      },
    });
    const pub = await s.json(`/events/${made.id}/publish`, { method: "POST", json: {} });
    codes.push(pub.code);
  }
  return codes;
}

/* ------------------------------ 材料 ------------------------------ */
const MIME: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  md: "text/markdown",
  txt: "text/plain",
  html: "text/html",
};

export async function uploadFile(s: Session, path: string, name: string) {
  const bytes = await readFile(path);
  const ext = name.split(".").pop()!;
  const created = await s.json("/materials/uploads", {
    method: "POST",
    json: {
      kind: "file",
      title: name,
      mime: MIME[ext],
      size_bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    },
  });
  const form = new FormData();
  for (const [k, v] of Object.entries<string>(created.upload.fields)) form.set(k, v);
  form.set("file", new Blob([bytes], { type: MIME[ext] }), name);
  const put = await fetch(created.upload.url, { method: "POST", body: form });
  if (!put.ok) throw new Error(`上传 ${name} 失败 ${put.status}`);
  await s.json(`/materials/${created.material.id}/complete`, { method: "POST", json: {} });
  return created.material.id as string;
}

export async function waitMaterials(s: Session, timeoutMs = 150_000) {
  const t0 = Date.now();
  for (;;) {
    const { items } = await s.json("/materials");
    if (
      items.every((m: any) => ["ready", "failed", "withdrawn"].includes(m.status)) ||
      Date.now() - t0 > timeoutMs
    )
      return items;
    await new Promise((r) => setTimeout(r, 3000));
  }
}

/* ------------------------------ 对话 ------------------------------ */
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
  const events: Ev[] = [];
  const reader = res.body.getReader();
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
  // 本轮没聊完（上游超时等）：和网页上点“重试”一样，隔几秒原样再发一次
  if (!retried && events.some((e) => e.type === "run.error")) {
    await new Promise((r) => setTimeout(r, 4000));
    return turn(s, conversationId, text, true, module);
  }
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

export async function simulate(p: Persona, transcript: string, cards: string, turnNo: number) {
  const system = `你在扮演一位参加线下活动的真人，用中文回复（如果设定里说主要用英文，就用英文），用第一人称，只说这个人会说的话。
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
  const body: any = await res.json();
  try {
    return JSON.parse(body.choices[0].message.content);
  } catch {
    return { message: "嗯", ask: [], confirm: { keep: "all", drop: [] }, done: false };
  }
}

/* ------------------------------ 一个人的全程 ------------------------------ */
export async function run(
  p: Persona,
  codes: string[],
  pre?: { s: Session; account: any; quiet?: boolean },
) {
  const log: string[] = [];
  const note = (line: string) => {
    log.push(line);
    console.info(`[${p.id}] ${line}`);
  };
  // pre：已经入场的人（比如活动期间加入、结束后才做画像的人）带着自己的会话来，不再重新注册
  const { s, account } = pre ?? (await signUp(p.name, p.birthYear, codes[p.event]));
  if (!pre) {
    await s.json("/account/handle", { method: "PATCH", json: { handle: p.handle } });
    await addContact(s, p.id);
  }
  const event = EVENTS[p.event]!;

  // 材料
  const uploaded: string[] = [];
  for (const f of p.files) uploaded.push(await uploadFile(s, join(DOCS, p.id, f.name), f.name));
  const linkResults: any[] = [];
  for (const url of p.links) {
    try {
      linkResults.push({
        url,
        ...(await s.json("/materials/links", { method: "POST", json: { url } })),
      });
    } catch (error) {
      linkResults.push({ url, rejected: String(error).slice(0, 200) });
    }
  }
  const materials = uploaded.length || p.links.length ? await waitMaterials(s) : [];
  note(
    `材料：${materials.map((m: any) => `${m.title ?? m.url ?? m.kind}=${m.status}`).join("；") || "无"}；链接提交：${linkResults.map((l) => (l.rejected ? "被拒绝" : (l.status ?? "ok"))).join("/") || "无"}`,
  );

  const conversationId = crypto.randomUUID();
  const opening = [
    `我是${p.name}。`,
    `我要参加的活动是「${event.title}」。`,
    p.files.length
      ? `我上传了这些文件：${p.files.map((f) => f.name).join("、")}。`
      : "我没有现成的资料。",
    p.links.length ? `我的链接：${p.links.join(" ")}。` : "",
    "请开始帮我聊出画像，一次只问我一个问题。",
  ].join("");

  const transcript: string[] = [];
  const toolLog: any[] = [];
  const cardsSeen: any[] = [];
  let say = opening;
  let done = false;
  let turns = 0;
  for (; turns < MAX_TURNS; turns++) {
    transcript.push(`我：${say}`);
    const events = await turn(s, conversationId, say);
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
    cardsSeen.push(...directives.map((d: any) => ({ turn: turns + 1, tool: d.tool })));
    const asks = directives.filter((d: any) => d.tool === "ui.ask");
    const confirms = directives.filter((d: any) => d.tool === "ui.confirm_facts");
    const cardText = [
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
          `确认卡「${d.args.prompt ?? "请确认"}」：\n${d.args.items.map((it: any, i: number) => `${i + 1}. ${it.text}${it.quote ? `（原话：${it.quote}）` : ""}`).join("\n")}`,
      ),
    ].join("\n");

    const sim = await simulate(p, transcript.slice(-16).join("\n"), cardText, turns + 1);
    const parts: string[] = [];

    // 选项卡：点选；带 writes 的由服务端写进页面，和网页一致
    for (const d of asks) {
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
    // 确认卡
    for (const d of confirms) {
      const n = d.args.items.length;
      const drop = new Set<number>((sim.confirm?.drop ?? []).map(Number));
      const keepAll = sim.confirm?.keep === "all" || !sim.confirm?.keep;
      const keep = keepAll
        ? [...Array(n).keys()].map((i) => i + 1).filter((i) => !drop.has(i))
        : (sim.confirm.keep as unknown[]).map(Number).filter((i) => !drop.has(i));
      try {
        if (keep.length)
          await s.json("/me/profile/facts/confirm", {
            method: "POST",
            json: { facts: keep.map((i) => d.args.items[i - 1].fact) },
          });
        if (drop.size)
          await s.json("/me/profile/facts/reject", {
            method: "POST",
            json: { facts: [...drop].map((i) => d.args.items[i - 1]?.fact).filter(Boolean) },
          });
      } catch (error) {
        note(`确认失败：${String(error).slice(0, 160)}`);
      }
      parts.push(
        drop.size
          ? `确认了 ${keep.length} 条，这几条不要：${[...drop].map((i) => d.args.items[i - 1]?.text).join("；")}`
          : `这 ${keep.length} 条都对`,
      );
    }
    if (sim.message?.trim()) parts.push(sim.message.trim());
    say = parts.join("；") || "好的，继续";
    done = Boolean(sim.done) && turns >= 5;
    if (done) {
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
      break;
    }
  }
  note(`对话 ${turns + 1} 轮，工具调用 ${toolLog.filter((t) => t.tool).length} 次`);

  // 看看画像现在什么样；仍有待确认的，本人在界面上一并确认（相当于看初稿时过一遍）
  let draft = await s.json("/me/profile/draft");
  note(
    `阶段 ${draft.stage}，待确认 ${draft.pending.length}，清单 ${draft.checklist.done}/${draft.checklist.total}`,
  );
  let publishResult: any;
  try {
    publishResult = await s.json("/me/profile/publish", { method: "POST", json: {} });
    note(`已发布 #${publishResult.pub_no}`);
  } catch (error) {
    publishResult = { error: String(error).slice(0, 300) };
    note(`发布失败：${publishResult.error}`);
  }
  draft = await s.json("/me/profile/draft");
  const anon = new Session();
  const page = await anon
    .json(`/profiles/${p.handle}/page`)
    .catch((error) => ({ error: String(error).slice(0, 200) }));
  const result = {
    conversationId,
    persona: { id: p.id, name: p.name, handle: p.handle, event: event.title, probes: p.probes },
    account,
    materials,
    linkResults,
    turns: turns + 1,
    transcript,
    toolLog,
    cardsSeen,
    draft,
    publishResult,
    page,
    log,
  };
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, `${p.id}.json`), JSON.stringify(result, null, 2));
  // 把本人的会话也交回去：后面的流程（比如中途改画像）还要用同一个账号
  return { ...result, session: s };
}

/* ------------------------------ 主流程 ------------------------------ */
if (process.argv[1]?.endsWith("run.ts")) {
  await mkdir(OUT, { recursive: true });
  const only = process.argv.slice(2);
  const list = PERSONAS.filter((p) => !only.length || only.includes(p.id));
  const stamp = Date.now() % 100000;
  // 每次跑，用户名带上后缀避免和上次的账号撞；handle 同理
  for (const p of list) {
    p.handle = `${p.handle}-${stamp}`.slice(0, 30);
  }
  const codes = await createEvents();
  await writeFile(
    join(OUT, "codes.json"),
    JSON.stringify(Object.fromEntries(EVENTS.map((e, i) => [e.title, codes[i]]))),
  );
  console.info("活动邀请码已生成", codes.length);
  const queue = [...list];
  const results: unknown[] = [];
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        try {
          results.push(await run(p, codes));
        } catch (error) {
          console.error(`[${p.id}] 失败：`, error);
          await writeFile(join(OUT, `${p.id}.error.txt`), String(error));
        }
      }
    }),
  );
  console.info(`完成 ${results.length}/${list.length}`);
}
void basename;
