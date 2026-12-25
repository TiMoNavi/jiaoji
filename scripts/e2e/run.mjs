/**
 * 整套联调：真实的进程、真实的 Postgres 和 Redis，经网关走一遍注册、建活动、
 * 交换联系方式、注销删除。登录用 mock-oidc.mjs。
 *
 *   E2E_DATABASE_URL=postgres://…/jiaoji_e2e E2E_REDIS_URL=redis://…/9 node scripts/e2e/run.mjs
 *
 * 数据库和 Redis 库要是专门为联调建的空库：脚本会跑迁移、建账号、删数据。
 * E2E_SPLIT_DATABASES=1 时每个服务各用一个库（库名加后缀），验证服务之间没有暗中依赖同一个库。
 * E2E_KEEP=1 时跑完不退出，供前端接上来手动看（API_ORIGIN=http://127.0.0.1:14200）。
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { startMockOidc } from "./mock-oidc.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const databaseUrl = process.env.E2E_DATABASE_URL;
const redisUrl = process.env.E2E_REDIS_URL;
if (!databaseUrl || !redisUrl) throw new Error("需要 E2E_DATABASE_URL 和 E2E_REDIS_URL");
if (!new URL(databaseUrl).pathname.includes("e2e")) {
  throw new Error("E2E_DATABASE_URL 的库名要带 e2e，避免对开发库动手");
}

const origin = process.env.E2E_ORIGIN ?? "http://localhost:3000";
const ports = {
  core: 14000,
  identity: 14002,
  contact: 14003,
  material: 14004,
  match: 14005,
  agent: 14006,
  profile: 14007,
  event: 14008,
  assistant: 14009,
  activity: 14010,
  file: 14011,
  roster: 14012,
  onboarding: 14013,
  signup: 14014,
  share: 14015,
  gateway: 14200,
  oidc: 14400,
};
const gateway = `http://127.0.0.1:${ports.gateway}`;
const secret = () => randomBytes(32).toString("hex");
const shared = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  REDIS_URL: redisUrl,
  AUTH_PUBLIC_ORIGIN: origin,
  EVENT_CONSUMERS_ENABLED: "1",
};
// 和 compose 一样：每个进程拿到全部服务的地址
for (const [name, port] of Object.entries(ports)) {
  if (name === "core" || name === "gateway" || name === "oidc") continue;
  shared[`${name.toUpperCase()}_SERVICE_URL`] = `http://127.0.0.1:${port}`;
}
// 和 gen-env.sh 一样：每个服务一个密钥，各家拿到的是哈希
const tokens = Object.fromEntries(
  Object.keys(ports).map((name) => [name === "core" ? "api" : name, secret()]),
);
shared.INTERNAL_CALLER_HASHES = Object.entries(tokens)
  .map(([name, token]) => `${name}:${createHash("sha256").update(token).digest("hex")}`)
  .join(",");
shared.TOOL_SERVICE_URLS = ["core", "profile", "event", "activity", "match", "material"]
  .map((name) => `http://127.0.0.1:${ports[name]}`)
  .join(",");
const contactKey = secret();
const client = { id: "jiaoji-e2e", secret: secret() };

const split = process.env.E2E_SPLIT_DATABASES === "1";
const serviceNames = [
  "identity",
  "event",
  "material",
  "contact",
  "profile",
  "agent",
  "assistant",
  "activity",
  "file",
  "roster",
  "onboarding",
  "signup",
];
/** 某个服务的库：共用时就是那一个，分库时库名加服务名 */
const databaseOf = (name) => {
  if (!split || !serviceNames.includes(name)) return databaseUrl;
  const url = new URL(databaseUrl);
  url.pathname = `${url.pathname}_${name}`;
  return url.href;
};
const databases = [...new Set(["core", ...serviceNames].map(databaseOf))];

/** 拆出去的服务各用一个只能碰自己表的登录账号 */
const serviceLogin = (role) => {
  const password = secret();
  const username = `${role}_e2e`;
  const at = databaseOf(role.replace("jiaoji_", ""));
  const url = Object.assign(new URL(at), { username, password }).href;
  return { role, username, password, url };
};
const contactLogin = serviceLogin("jiaoji_contact");
const materialLogin = serviceLogin("jiaoji_material");
const agentLogin = serviceLogin("jiaoji_agent");
const assistantLogin = serviceLogin("jiaoji_assistant");
const profileLogin = serviceLogin("jiaoji_profile");
const identityLogin = serviceLogin("jiaoji_identity");
const eventLogin = serviceLogin("jiaoji_event");
const activityLogin = serviceLogin("jiaoji_activity");
const fileLogin = serviceLogin("jiaoji_file");
const rosterLogin = serviceLogin("jiaoji_roster");
const onboardingLogin = serviceLogin("jiaoji_onboarding");
const signupLogin = serviceLogin("jiaoji_signup");
const mcpKey = secret();

function step(title) {
  console.info(`✔ ${title}`);
}
function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail ? `：${JSON.stringify(detail)}` : ""}`);
}

function run(directory, script, url) {
  const result = spawnSync("node_modules/.bin/tsx", [script], {
    cwd: `${root}/${directory}`,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, DATABASE_URL: url },
    stdio: "inherit",
  });
  assert(result.status === 0, `${script} 失败`);
}

const children = [];
function start(name, directory, script, env) {
  const child = spawn("node_modules/.bin/tsx", [script], {
    cwd: `${root}/${directory}`,
    env: { ...shared, SERVICE_TOKEN: tokens[name === "core" ? "api" : name], ...env },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (chunk) => process.stdout.write(`  [${name}] ${chunk}`));
  }
  children.push(child);
  return child;
}
function stop(child) {
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    // 已经退出了
  }
}
function stopAll() {
  children.forEach(stop);
}

async function until(label, check, seconds = 90) {
  const deadline = Date.now() + seconds * 1000;
  let last;
  while (Date.now() < deadline) {
    try {
      if (await check()) return;
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`等不到：${label}${last ? `（${last.message}）` : ""}`);
}

/** 一个浏览器：自己的 Cookie，经网关访问 */
function browser() {
  const jar = new Map();
  return async (path, { method = "GET", body, expect } = {}) => {
    const response = await fetch(`${gateway}${path}`, {
      method,
      redirect: "manual",
      headers: {
        Origin: origin,
        Cookie: [...jar].map(([name, value]) => `${name}=${value}`).join("; "),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(";");
      const at = pair.indexOf("=");
      const name = pair.slice(0, at);
      if (pair.slice(at + 1)) jar.set(name, pair.slice(at + 1));
      else jar.delete(name);
    }
    const text = await response.text();
    if (expect) {
      assert(response.status === expect, `${method} ${path} 应该返回 ${expect}`, {
        status: response.status,
        body: text.slice(0, 500),
      });
    }
    const json = response.headers.get("content-type")?.includes("json");
    return {
      status: response.status,
      headers: response.headers,
      data: json ? JSON.parse(text) : text,
    };
  };
}

async function register(name, displayName, extra = {}) {
  const request = browser();
  const login = await request(`/api/auth/login?return_to=/workspace&login_hint=${name}`, {
    expect: 303,
  });
  const provider = await fetch(login.headers.get("location"), { redirect: "manual" });
  const callback = new URL(provider.headers.get("location"));
  assert(callback.origin === origin, "回调没有指向站点来源", callback.href);
  await request(`${callback.pathname}${callback.search}`, { expect: 303 });
  const { data } = await request("/api/auth/registration", { expect: 200 });
  const account = await request("/api/auth/register", {
    method: "POST",
    expect: 201,
    body: {
      display_name: displayName,
      birth_year: 1995,
      terms_version: data.policy_versions.terms,
      privacy_version: data.policy_versions.privacy,
      ...extra,
    },
  });
  await request("/api/account/me", { expect: 200 });
  return { request, id: account.data.id, invite: account.data.invite };
}

async function scenario(sqlOf) {
  const alice = await register("alice", "联调甲");
  const bob = await register("bob", "联调乙");
  step("两个账号经网关完成登录和注册");

  const event = await alice.request("/api/events", {
    method: "POST",
    expect: 201,
    body: {
      title: "联调活动",
      description: "只在联调库里存在",
      starts_at: new Date(Date.now() + 3600_000).toISOString(),
      ends_at: new Date(Date.now() + 7200_000).toISOString(),
      location: "本机",
      organizer_name: "联调甲",
    },
  });
  const published = await alice.request(`/api/events/${event.data.id}/publish`, {
    method: "POST",
    expect: 200,
  });
  await bob.request(`/api/invites/${published.data.code}/join`, {
    method: "POST",
    expect: 200,
  });
  step("建活动、发布、凭邀请码加入");
  const carol = await register("carol", "联调丙", { invite_code: published.data.code });
  assert(carol.invite && "state" in carol.invite, "注册时的邀请码没有生效", carol.invite);
  step("注册时带邀请码：账号服务请活动模块加人");

  await alice.request(`/api/events/${event.data.id}/posts`, {
    method: "POST",
    expect: 201,
    body: { body: "广场能发帖" },
  });
  const posts = await bob.request(`/api/events/${event.data.id}/posts`, { expect: 200 });
  assert(posts.data.items?.length === 1, "广场里应该有一条帖子", posts.data);
  step("活动服务：广场发帖、成员可读（名片来自账号服务）");

  // 板块归 activity 服务：身份和名单经内部接口问活动服务
  const activitiesPath = `/api/events/${event.data.id}/activities`;
  await alice.request(activitiesPath, { method: "POST", body: { kind: "team" }, expect: 201 });
  await bob.request(activitiesPath, { method: "POST", body: { kind: "team" }, expect: 403 });
  await bob.request(activitiesPath, { expect: 200 });
  step("活动板块服务：主办方开组队板块，成员可读");

  // 项目附件：看板判断权限，位置记在 file 服务自己的表里
  const board = await alice.request(activitiesPath, {
    method: "POST",
    body: { kind: "board" },
    expect: 201,
  });
  const boardPath = `${activitiesPath}/${board.data.id}`;
  const submitted = await bob.request(`${boardPath}/actions`, {
    method: "POST",
    body: {
      action: "submit",
      input: { title: "联调项目", summary: "", url: "" },
      request_id: randomUUID(),
    },
    expect: 200,
  });
  const entry = submitted.data.data.entries[0].id;
  const ticket = await bob.request(`${boardPath}/entries/${entry}/files`, {
    method: "POST",
    body: { name: "说明.pdf", size: 1024 },
    expect: 201,
  });
  assert(ticket.data.url && ticket.data.fields, "没拿到直传凭据", ticket.data);
  const attached = await alice.request(`${boardPath}/files`, { expect: 200 });
  assert(attached.data.files.length === 0, "没传完的附件不该出现", attached.data);
  step("附件服务：经看板拿上传凭据，没传完的不显示");

  // 名单：roster 服务经内部接口问账号、活动和画像服务
  const rosterPath = `/api/events/${event.data.id}/roster`;
  await alice.request(`${rosterPath}/import`, {
    method: "POST",
    expect: 200,
    body: {
      filename: "名单.csv",
      content: Buffer.from("姓名,学号,单位\n联调乙,E2E001,联调学院").toString("base64"),
      mapping: { 姓名: "name", 学号: "student_id", 单位: "org" },
      methods: ["student_code"],
      informed: true,
    },
  });
  await bob.request(rosterPath, { expect: 403 });
  const codes = await alice.request(`${rosterPath}/credentials`, {
    method: "POST",
    expect: 200,
    body: { kind: "code" },
  });
  const claimed = await bob.request("/api/roster/claim", {
    method: "POST",
    expect: 200,
    body: {
      invite_code: published.data.code,
      method: "student_code",
      student_id: "E2E001",
      secret: codes.data.items[0].secret,
    },
  });
  assert(claimed.data.state === "claimed", "核验码应该能认领", claimed.data);
  await bob.request(`${rosterPath}/mine`, {
    method: "PUT",
    expect: 204,
    body: claimed.data.prefill,
  });
  const rosterNow = await alice.request(rosterPath, { expect: 200 });
  assert(rosterNow.data.claimed === 1, "名单应该记下认领", rosterNow.data);
  step("名单服务：导入、发核验码、认领、预填资料");

  // 统计：core 向各服务要总数
  const reportPath = `/api/reports/events/${event.data.id}`;
  await bob.request(reportPath, { expect: 403 });
  const report = await alice.request(reportPath, { expect: 200 });
  const titles = report.data.sections.map((section) => section.title);
  for (const title of ["报名", "画像", "组队", "项目看板", "连接"]) {
    assert(
      titles.some((item) => item.includes(title.slice(0, 2))),
      `统计里缺 ${title}`,
      titles,
    );
  }
  assert(report.data.tables.includes("报名表"), "应该能导出报名表", report.data);
  step("活动统计：账号、活动、板块、名单、联系方式的总数拼在一起");

  // 画像服务自己的接口经网关到它；进场资料在 core 收下后经内部接口存进画像服务
  const draft = await alice.request("/api/me/profile/draft", { expect: 200 });
  assert(draft.data.profile.owner.displayName === "联调甲", "画像草稿没拿到名片", draft.data);
  await alice.request("/api/me/onboarding", {
    method: "PUT",
    expect: 200,
    body: { name: "联调甲", role: "测试", skills: ["联调"], interests: [], material: "" },
  });
  const stored = await alice.request("/api/me/onboarding", { expect: 200 });
  assert(stored.data.profile?.role === "测试", "进场资料没有存下来", stored.data);
  await alice.request("/api/events/" + event.data.id + "/members", { expect: 200 });
  step("画像服务：草稿、进场资料、主办方看名单");

  // core 经内部接口写进联系方式服务
  await bob.request("/api/me/contacts", {
    method: "POST",
    expect: 201,
    body: { kind: "wechat_id", value: "e2e_bob_wx", label: "", audience: "connected" },
  });
  const sent = await alice.request("/api/contacts/requests", {
    method: "POST",
    expect: 201,
    body: { target_id: bob.id, message: "想认识一下" },
  });
  await bob.request(`/api/contacts/requests/${sent.data.id}`, {
    method: "PATCH",
    expect: 200,
    body: { decision: "accepted" },
  });
  const inbox = await alice.request("/api/contacts/inbox", { expect: 200 });
  assert(
    inbox.data.contacts[0]?.channels[0]?.value === "e2e_bob_wx",
    "同意后应该看到对方的联系方式",
    inbox.data,
  );
  step("联系方式服务：添加、发请求、同意、查看（认人和同场来自 core）");

  const bobAccount = await bob.request("/api/account/me", { expect: 200 });
  const page = await alice.request(`/api/profiles/${bobAccount.data.handle}`, { expect: 200 });
  assert(
    page.data.contacts.some((item) => item.value === "e2e_bob_wx"),
    "主页应该带出已交换的联系方式",
    page.data,
  );
  step("个人主页经内部接口带出联系方式");

  const materials = await alice.request("/api/materials", { expect: 200 });
  assert(materials.data.items.length === 0, "材料列表应该是空的", materials.data);
  // 访谈视图在 core，资料摘要经内部接口问材料服务
  await alice.request("/api/me/profile/draft", { expect: 200 });
  step("材料服务：经网关列资料（认人来自 core）");

  // bob 没发布画像，所以是“找不到”；能走到这一步说明认人、同场和取画像都经内部接口通了
  const person = await alice.request(`/api/match/people/${bob.id}`, { expect: 404 });
  assert(person.data.error.message.includes("找不到这个人"), "应该是推荐服务的回答", person.data);
  step("推荐服务：经网关取人（认人、同场、画像来自 core）");

  // 对话归 agent：新对话经它建，core 起草活动的预览经内部接口读它
  const chat = await alice.request(`/api/events/${event.data.id}/conversation`, {
    method: "POST",
    expect: 200,
  });
  await alice.request(`/api/events/by-conversation/${chat.data.id}`, { expect: 200 });
  const tools = await fetch(`http://127.0.0.1:${ports.agent}/mcp/profile`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${mcpKey}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  const listed = await tools.json();
  assert(
    listed.result?.tools?.some((tool) => tool.name === "profile_propose"),
    "agent 应该从 core 拿到画像工具",
    listed,
  );
  const eventTools = await fetch(`http://127.0.0.1:${ports.agent}/mcp/event`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${mcpKey}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
  });
  const eventListed = await eventTools.json();
  assert(
    eventListed.result?.tools?.some((tool) => tool.name === "event_propose"),
    "agent 应该从活动服务拿到办活动工具",
    eventListed,
  );
  await alice.request(`/api/conversations/${chat.data.id}`, { method: "DELETE", expect: 204 });
  step("对话服务：建对话、core 经内部接口读、从 core 取 AI 工具、删对话");

  // 助手：主办方关掉“搜索合适的人”后，同一个调用被助手服务拦下
  const assistantsPath = `/api/assistants/events/${event.data.id}`;
  const before = await alice.request(assistantsPath, { expect: 200 });
  const [people] = before.data.assistants;
  assert(people.version === 0 && people.enabled, "没改过的助手应该是默认配置", before.data);
  assert(
    before.data.capabilities.every((capability) => capability.available),
    "能力都应该有服务提供",
    before.data.capabilities,
  );
  await bob.request(assistantsPath, { expect: 403 });
  const { preset, audience: _audience, ...settings } = people;
  await alice.request(`${assistantsPath}/${preset}`, {
    method: "PUT",
    body: { ...settings, capabilities: ["event.info"] },
    expect: 200,
  });
  const ask = async (name) => {
    const internal = (method, input) =>
      fetch(`http://127.0.0.1:${ports.assistant}/internal/assistant/${method}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer agent.${tokens.agent}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(input),
      }).then((response) => response.json());
    const { assistant } = await internal("resolve", { user_id: bob.id, preset });
    return internal("call", {
      ref: assistant.ref,
      event_id: assistant.event_id,
      owner: { userId: bob.id, conversationId: chat.data.id, turn: 1 },
      namespace: "match",
      name,
      input: {},
    });
  };
  const allowed = await ask("match_event_info");
  assert(allowed.denied === null, "活动信息应该可用", allowed);
  const refused = await ask("match_browse");
  assert(refused.denied?.includes("搜索合适的人"), "没开放的能力应该被拒绝", refused);
  step("助手：主办方勾选能力，没勾的由助手服务拦下");

  await bob.request("/api/account/me", { method: "DELETE", expect: 202 });
  await bob.request("/api/account/me", { expect: 401 });
  await until("注销删除清掉联系方式", async () => {
    const [contacts] = await sqlOf("contact")`select
      (select count(*) from contact.contact_channels where user_id = ${bob.id})::int as channels,
      (select count(*) from contact.contact_grants where target_id = ${bob.id}
         or requester_id = ${bob.id})::int as grants`;
    const [events] = await sqlOf("signup")`select
      count(*)::int as members from signup.event_members where user_id = ${bob.id}`;
    const [accounts] = await sqlOf("identity")`select
      count(*)::int as logins from identity.identities where user_id = ${bob.id}`;
    const row = { ...contacts, ...events, ...accounts };
    if (row.channels || row.grants || row.members || row.logins)
      throw new Error(JSON.stringify(row));
    return true;
  });
  step("注销：事件经 Redis 投递，账号、联系方式等服务各删各的");
  return { alice };
}

/** 联系方式服务挂掉：主页照常打开，只有联系方式相关的接口报暂时不可用 */
async function outage(contact, { alice }) {
  stop(contact);
  await until("联系方式服务停下", async () =>
    fetch(`http://127.0.0.1:${ports.contact}/api/health`).then(
      () => false,
      () => true,
    ),
  );
  const { data } = await alice.request("/api/account/me", { expect: 200 });
  const page = await alice.request(`/api/profiles/${data.handle}`, { expect: 200 });
  assert(page.data.contacts.length === 0, "服务停了还返回了联系方式", page.data);
  await alice.request("/api/me/contacts", { expect: 503 });
  await alice.request("/api/contacts/inbox", { expect: 502 });
  step("联系方式服务停掉：主页照常，相关接口报暂时不可用");
}

async function main() {
  const postgres = createRequire(`${root}/packages/db/package.json`)("postgres");
  const connect = (url) => postgres(url, { max: 1, onnotice: () => {} });
  const sql = connect(databaseUrl);
  for (const url of databases) {
    const name = new URL(url).pathname.slice(1);
    const [found] = await sql`select 1 from pg_database where datname = ${name}`;
    if (!found) await sql.unsafe(`CREATE DATABASE "${name}"`);
    run("packages/db", "scripts/migrate.ts", url);
    run("packages/db", "scripts/roles.ts", url);
  }
  const pools = new Map(databases.map((url) => [url, url === databaseUrl ? sql : connect(url)]));
  const sqlOf = (name) => pools.get(databaseOf(name));
  for (const { role, username, password } of [
    contactLogin,
    materialLogin,
    agentLogin,
    assistantLogin,
    profileLogin,
    identityLogin,
    eventLogin,
    activityLogin,
    fileLogin,
    rosterLogin,
    onboardingLogin,
    signupLogin,
  ]) {
    await sql.unsafe(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${username}') THEN
        CREATE ROLE ${username} LOGIN;
      END IF;
    END $$`);
    await sql.unsafe(`ALTER ROLE ${username} LOGIN PASSWORD '${password}'`);
    await sql.unsafe(`GRANT ${role} TO ${username}`);
  }

  const oidc = await startMockOidc({
    port: ports.oidc,
    clientId: client.id,
    redirectUri: `${origin}/api/auth/callback`,
  });
  try {
    start("core", "apps/api", "src/index.ts", { API_PORT: String(ports.core) });
    start("identity", "services/identity", "src/main.ts", {
      DATABASE_URL: identityLogin.url,
      IDENTITY_PORT: String(ports.identity),
      LOGTO_ISSUER: oidc.issuer,
      LOGTO_CLIENT_ID: client.id,
      LOGTO_CLIENT_SECRET: client.secret,
      IDENTITY_HASH_KEY: secret(),
      TERMS_POLICY_VERSION: "e2e",
      PRIVACY_POLICY_VERSION: "e2e",
      MATCH_POLICY_VERSION: "e2e",
      AUTH_REGISTER_PAGE: "/register",
    });
    const contact = start("contact", "services/contact", "src/main.ts", {
      DATABASE_URL: contactLogin.url,
      CONTACT_PORT: String(ports.contact),
      CONTACT_ENCRYPTION_KEY: contactKey,
    });
    // 对象存储没配：文字帖不受影响，这里不传图
    start("event", "services/event", "src/main.ts", {
      DATABASE_URL: eventLogin.url,
      EVENT_PORT: String(ports.event),
    });
    start("activity", "services/activity", "src/main.ts", {
      DATABASE_URL: activityLogin.url,
      ACTIVITY_PORT: String(ports.activity),
    });
    // 签上传地址不用连对象存储；这里不真的传文件，也不需要扫描
    start("file", "services/file", "src/main.ts", {
      DATABASE_URL: fileLogin.url,
      FILE_PORT: String(ports.file),
      CLAMAV_HOST: "127.0.0.1",
      S3_ENDPOINT: "http://127.0.0.1:9",
      S3_BUCKET: "e2e",
      S3_ACCESS_KEY_ID: "e2e",
      S3_SECRET_ACCESS_KEY: secret(),
    });
    start("roster", "services/roster", "src/main.ts", {
      DATABASE_URL: rosterLogin.url,
      ROSTER_PORT: String(ports.roster),
    });
    start("onboarding", "services/onboarding", "src/main.ts", {
      DATABASE_URL: onboardingLogin.url,
      ONBOARDING_PORT: String(ports.onboarding),
    });
    start("signup", "services/signup", "src/main.ts", {
      DATABASE_URL: signupLogin.url,
      SIGNUP_PORT: String(ports.signup),
    });
    // 对象存储没配：邀请页照常，这里不传海报
    start("share", "services/share", "src/main.ts", { SHARE_PORT: String(ports.share) });
    // 解析器和对象存储给的是空地址：这里只验证接线和账号权限，不传文件
    start("material", "services/material", "src/main.ts", {
      DATABASE_URL: materialLogin.url,
      MATERIAL_PORT: String(ports.material),
      MATERIAL_REDACTION_KEY: secret(),
      MATERIAL_PARSER_URL: "http://127.0.0.1:9",
      MATERIAL_PARSER_TOKEN: secret(),
      S3_ENDPOINT: "http://127.0.0.1:9",
      S3_BUCKET: "e2e",
      S3_ACCESS_KEY_ID: "e2e",
      S3_SECRET_ACCESS_KEY: secret(),
    });
    // 模型地址是空的：这里只验证接线和取数，不做找人
    start("profile", "services/profile", "src/main.ts", {
      DATABASE_URL: profileLogin.url,
      PROFILE_PORT: String(ports.profile),
    });
    start("match", "services/match", "src/main.ts", {
      MATCH_PORT: String(ports.match),
      DEEPSEEK_API_KEY: "e2e",
      DEEPSEEK_BASE_URL: "http://127.0.0.1:9",
    });
    // LibreChat 给的是空地址：这里只验证接线、账号权限和工具清单，不跑对话
    start("agent", "services/agent", "src/main.ts", {
      DATABASE_URL: agentLogin.url,
      AGENT_PORT: String(ports.agent),
      LIBRECHAT_URL: "http://127.0.0.1:9",
      LIBRECHAT_API_KEY: "e2e",
      LIBRECHAT_ECHO_AGENT_ID: "e2e",
      MCP_SERVICE_KEY: mcpKey,
    });
    start("assistant", "services/assistant", "src/main.ts", {
      DATABASE_URL: assistantLogin.url,
      ASSISTANT_PORT: String(ports.assistant),
    });
    start("gateway", "apps/gateway", "src/index.ts", {
      GATEWAY_PORT: String(ports.gateway),
      UPSTREAM_CORE: `http://127.0.0.1:${ports.core}`,
      UPSTREAM_CONTACT: `http://127.0.0.1:${ports.contact}`,
      UPSTREAM_MATERIAL: `http://127.0.0.1:${ports.material}`,
      UPSTREAM_MATCH: `http://127.0.0.1:${ports.match}`,
      UPSTREAM_AGENT: `http://127.0.0.1:${ports.agent}`,
      UPSTREAM_ASSISTANT: `http://127.0.0.1:${ports.assistant}`,
      UPSTREAM_ROSTER: `http://127.0.0.1:${ports.roster}`,
      UPSTREAM_ONBOARDING: `http://127.0.0.1:${ports.onboarding}`,
      UPSTREAM_SIGNUP: `http://127.0.0.1:${ports.signup}`,
      UPSTREAM_SHARE: `http://127.0.0.1:${ports.share}`,
      UPSTREAM_PROFILE: `http://127.0.0.1:${ports.profile}`,
      UPSTREAM_IDENTITY: `http://127.0.0.1:${ports.identity}`,
      UPSTREAM_EVENT: `http://127.0.0.1:${ports.event}`,
      UPSTREAM_ACTIVITY: `http://127.0.0.1:${ports.activity}`,
    });
    start("worker", "apps/worker", "src/index.ts", {
      DATABASE_URL: databaseUrl,
      ...(split
        ? {
            OUTBOX_DATABASES: ["core", ...serviceNames]
              .map((name) => `${name}=${databaseOf(name)}`)
              .join(","),
          }
        : {}),
      EVENT_RELAY_ENABLED: "1",
    });
    // 先直接问 core，免得启动期间网关刷一屏“上游不可用”
    await until("core 就绪", async () => {
      const response = await fetch(`http://127.0.0.1:${ports.core}/api/health`);
      return response.ok;
    });
    await until("material 就绪", async () => {
      const response = await fetch(`http://127.0.0.1:${ports.material}/api/health`);
      return response.ok;
    });
    await until("match 就绪", async () => {
      const response = await fetch(`http://127.0.0.1:${ports.match}/api/health`);
      return response.ok;
    });
    await until("agent 就绪", async () => {
      const response = await fetch(`http://127.0.0.1:${ports.agent}/api/health`);
      return response.ok;
    });
    await until("assistant 就绪", async () => {
      const response = await fetch(`http://127.0.0.1:${ports.assistant}/api/health`);
      return response.ok;
    });
    await until("profile 就绪", async () => {
      const response = await fetch(`http://127.0.0.1:${ports.profile}/api/health`);
      return response.ok;
    });
    await until("onboarding 就绪", async () => {
      const response = await fetch(`http://127.0.0.1:${ports.onboarding}/api/health`);
      return response.ok;
    });
    await until("signup 就绪", async () => {
      const response = await fetch(`http://127.0.0.1:${ports.signup}/api/health`);
      return response.ok;
    });
    await until("share 就绪", async () => {
      const response = await fetch(`http://127.0.0.1:${ports.share}/api/health`);
      return response.ok;
    });
    await until("identity 就绪", async () => {
      const response = await fetch(`http://127.0.0.1:${ports.identity}/api/health`);
      return response.ok;
    });
    await until("event 就绪", async () => {
      const response = await fetch(`http://127.0.0.1:${ports.event}/api/health`);
      return response.ok;
    });
    await until("activity 就绪", async () => {
      const response = await fetch(`http://127.0.0.1:${ports.activity}/api/health`);
      return response.ok;
    });
    await until("file 就绪", async () => {
      const response = await fetch(`http://127.0.0.1:${ports.file}/api/health`);
      return response.ok;
    });
    await until("roster 就绪", async () => {
      const response = await fetch(`http://127.0.0.1:${ports.roster}/api/health`);
      return response.ok;
    });
    await until("网关就绪", async () => (await fetch(`${gateway}/api/health`)).ok);
    await until("contact 就绪", async () => {
      const response = await fetch(`http://127.0.0.1:${ports.contact}/api/health`);
      return response.ok;
    });
    const people = await scenario(sqlOf);
    // 保持运行时要留着联系方式服务给人看，不做停机检查
    if (process.env.E2E_KEEP !== "1") await outage(contact, people);
    console.info("联调通过");
    if (process.env.E2E_KEEP === "1") {
      console.info(`进程保持运行：网关 ${gateway}。Ctrl+C 结束`);
      await new Promise((resolve) => {
        process.once("SIGINT", resolve);
        process.once("SIGTERM", resolve);
      });
    }
  } finally {
    stopAll();
    oidc.close();
    await Promise.all([...pools.values()].map((pool) => pool.end()));
  }
}

await main();
