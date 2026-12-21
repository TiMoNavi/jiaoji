/**
 * 用真实接口取每个人已发布画像的三种视角：陌生访客、同场参与者、本人。
 * 同场参与者用一个新注册的“看客”账号加入各场活动（邀请码从活动主办方的接口取）。
 *   node --env-file=infra/.local/runtime.env --import tsx tools/profile-trial/views.ts
 * 读 .local/out/*.json（要有 persona.handle），写回 views 字段。
 */
import { readFile, readdir, writeFile } from "node:fs/promises";
import { EVENTS } from "./personas";

const API = process.env.TRIAL_API ?? "http://127.0.0.1:4000/api";
const ORIGIN = process.env.AUTH_PUBLIC_ORIGIN ?? "http://localhost:3000";
const OUT = new URL("./.local/out/", import.meta.url).pathname;

class Session {
  jar = new Map<string, string>();
  async json(path: string, init: RequestInit & { json?: unknown } = {}) {
    const headers = new Headers(init.headers);
    if (this.jar.size) headers.set("Cookie", [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "));
    headers.set("Origin", ORIGIN);
    if (init.json !== undefined) headers.set("Content-Type", "application/json");
    const res = await fetch(API + path, {
      ...init,
      headers,
      body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
      redirect: "manual",
    });
    for (const line of res.headers.getSetCookie?.() ?? []) {
      const [pair] = line.split(";");
      const at = pair!.indexOf("=");
      const value = pair!.slice(at + 1);
      if (value === "" || /max-age=0/i.test(line)) this.jar.delete(pair!.slice(0, at));
      else this.jar.set(pair!.slice(0, at), value);
    }
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }
}

const files = (await readdir(OUT)).filter((f) => /^p\d+\.json$/.test(f)).sort();
const results = await Promise.all(
  files.map(async (f) => JSON.parse(await readFile(OUT + f, "utf8"))),
);
// 活动邀请码：主办方账号在 run.ts 里创建；这里用 handle 找到每个人加入的活动，借他们自己的登录不可行，
// 所以从 /api/me/profile/draft 的 event 字段拿活动 id，再请主办方……为简单起见，直接从数据库读：TRIAL_CODES=标题:码,标题:码
const codes = Object.fromEntries(
  (process.env.TRIAL_CODES ?? "")
    .split(",")
    .filter(Boolean)
    .map((p) => p.split(":") as [string, string]),
);
const viewers = new Map<string, Session>();
for (const e of EVENTS) {
  const code = codes[e.title];
  if (!code) continue;
  const s = new Session();
  await s.json("/auth/login?return_to=/");
  await s.json(`/auth/callback?as=${encodeURIComponent(`看客-${e.kind}-${Date.now() % 100000}`)}`);
  const r = await s.json("/auth/register", {
    method: "POST",
    json: {
      display_name: "试跑看客",
      birth_year: 1990,
      privacy_version: "local",
      terms_version: "local",
      invite_code: code,
    },
  });
  if (r.status >= 300) console.warn("看客注册失败", e.title, r.status);
  viewers.set(e.title, s);
}
for (const r of results) {
  const handle = r.persona.handle;
  const anon = await new Session().json(`/profiles/${handle}/page`);
  const viewer = viewers.get(r.persona.event);
  const member = viewer ? await viewer.json(`/profiles/${handle}/page`) : null;
  r.views = {
    anyone: anon.body?.profile ?? { error: anon.status },
    event: member?.body?.profile ?? (member ? { error: member.status } : null),
  };
  await writeFile(OUT + `${r.persona.id}.json`, JSON.stringify(r, null, 2));
  console.info(
    r.persona.id,
    "陌生访客",
    anon.body?.profile?.facts?.length ?? anon.status,
    "同场",
    member?.body?.profile?.facts?.length ?? member?.status,
  );
}
