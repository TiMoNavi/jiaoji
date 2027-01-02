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
import { interview } from "./interview";

export { simulate, turn } from "./interview";

const API = process.env.TRIAL_API ?? "http://127.0.0.1:4000/api";
const ORIGIN = process.env.AUTH_PUBLIC_ORIGIN ?? "http://localhost:3000";
const OUT = new URL("./.local/out/", import.meta.url).pathname;
const DOCS = new URL("./.local/docs/", import.meta.url).pathname;
const CONCURRENCY = Number(process.env.TRIAL_CONCURRENCY ?? 3);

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
export async function signUp(name: string, invite?: string) {
  const s = new Session();
  await s.raw("/auth/login?return_to=/");
  await s.raw(`/auth/callback?as=${encodeURIComponent(`${name}-${RUN}`)}`);
  const account = await s.json("/auth/register", {
    method: "POST",
    json: {
      display_name: name,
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
  const { s } = await signUp("试跑主办方");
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

type Note = (line: string) => void;

async function submitMaterials(s: Session, p: Persona, note: Note) {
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
  return { materials, linkResults };
}

function openingFor(p: Persona) {
  const event = EVENTS[p.event]!;
  return [
    `我是${p.name}。`,
    `我要参加的活动是「${event.title}」。`,
    p.files.length
      ? `我上传了这些文件：${p.files.map((f) => f.name).join("、")}。`
      : "我没有现成的资料。",
    p.links.length ? `我的链接：${p.links.join(" ")}。` : "",
    "请开始帮我聊出画像，一次只问我一个问题。",
  ].join("");
}

async function publish(s: Session, p: Persona, note: Note) {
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
  return { draft, publishResult, page };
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
  const { s, account } = pre ?? (await signUp(p.name, codes[p.event]));
  if (!pre) {
    await s.json("/account/handle", { method: "PATCH", json: { handle: p.handle } });
    await addContact(s, p.id);
  }
  const event = EVENTS[p.event]!;
  const submissions = await submitMaterials(s, p, note);
  const conversationId = crypto.randomUUID();
  const sessionLog = await interview(s, p, conversationId, openingFor(p), note);
  const publication = await publish(s, p, note);
  const result = {
    conversationId,
    persona: { id: p.id, name: p.name, handle: p.handle, event: event.title, probes: p.probes },
    account,
    ...submissions,
    ...sessionLog,
    ...publication,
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
