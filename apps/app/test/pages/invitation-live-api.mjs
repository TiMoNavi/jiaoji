/** 只准备本机联调活动、审批并交叉核对入场结果。账号由页面正常登录注册。 */
import { ports } from "../../../../scripts/e2e/ports.mjs";
export const site = "http://127.0.0.1:14772";
const gateway = `http://127.0.0.1:${ports.gateway}`;
export const mockLogin = `http://localhost:${ports.oidc}/oidc/auth`;

export class LiveFailure extends Error {}

export function check(condition, message) {
  if (!condition) throw new LiveFailure(message);
}

export function checkOrigins() {
  check(process.env.E2E_ORIGIN === site, "请将 E2E_ORIGIN 设为本机联调前端的 14772 端口");
  check(
    process.env.API_ORIGIN === gateway,
    `请将 API_ORIGIN 设为本机联调网关的 ${ports.gateway} 端口`,
  );
}

async function request(page, path, method, expected, data) {
  const url = new URL(path, gateway);
  check(url.origin === gateway && url.pathname.startsWith("/api/"), "拒绝访问联调网关以外的接口");
  const response = await page.request.fetch(url.href, {
    method,
    data,
    headers: { Origin: site },
    maxRedirects: 0,
    timeout: 20_000,
  });
  try {
    const status = response.status();
    check(status === expected, `网关应返回 ${expected}，实际为 ${status}`);
    if (status === 200 || status === 201) return await response.json();
  } finally {
    await response.dispose();
  }
}

const read = (page, path) => request(page, path, "GET", 200);
const post = (page, path, data) => request(page, path, "POST", 200, data);

export async function identity(page) {
  const { id, profile_published_at } = await read(page, "/api/me");
  check(typeof id === "string" && id.length > 0, "未取得已登录的虚构账号");
  check(profile_published_at === null, "测试账号不应已有发布的画像");
  const { profile } = await read(page, "/api/me/onboarding");
  check(profile === null, "入场不应自动填写画像资料");
  return id;
}

async function issueTicket(host, path) {
  const student = "LIVE307";
  const csv = "姓名,学号\n纸桥来宾," + student;
  const imported = await post(host, path + "/roster/import", {
    filename: "纸桥.csv",
    content: Buffer.from(csv).toString("base64"),
    mapping: { 姓名: "name", 学号: "student_id" },
    methods: ["student_code"],
    informed: true,
    admits: true,
  });
  check(imported.added === 1 && imported.issues.length === 0, "虚构名单导入失败");
  const { items } = await post(host, path + "/roster/credentials", { kind: "code" });
  const ticket = items.find((item) => item.student_id === student);
  check(ticket?.secret, "未能给本场虚构来宾签发核验码");
  return { student, secret: ticket.secret };
}

export async function prepare(host, policy) {
  const title = policy === "approval" ? "纸桥工坊 · 审批场" : "纸桥工坊 · 名单场";
  const { id } = await request(host, "/api/events", "POST", 201, {
    title,
    description: "本机邀请流程联调",
    starts_at: new Date(Date.now() + 3600_000).toISOString(),
    ends_at: new Date(Date.now() + 7200_000).toISOString(),
    location: "纸桥学院",
    organizer_name: "纸桥主办",
    join_policy: policy,
  });
  const path = "/api/events/" + encodeURIComponent(id);
  const ticket = policy === "roster" ? await issueTicket(host, path) : null;
  const event = await post(host, path + "/publish");
  check(event.status === "published" && event.join_policy === policy, "发布后的入场规则有误");
  check(/^[2-9A-HJKMNP-Z]{6,8}$/.test(event.code), "未取得有效活动邀请码");
  return { host, title, path, id, ticket, code: event.code, invitation: "/e/" + event.code };
}

export function approve(event, id) {
  return request(event.host, event.path + "/members/" + encodeURIComponent(id), "PATCH", 204, {
    action: "approve",
  });
}

export function refuseOrdinaryJoin(page, event) {
  return request(page, "/api/invites/" + event.code + "/join", "POST", 403);
}

export async function verifyStanding(page, event, id, state) {
  const { items } = await read(event.host, event.path + "/members");
  const rows = items.filter((row) => row.user_id === id);
  if (state === null) check(rows.length === 0, "未确认或未核验时不应出现报名记录");
  else {
    check(rows.length === 1 && rows[0].state === state, "主办方名单中的报名状态或人数有误");
    check(rows[0].role === "member" && !rows[0].duties.length, "普通来宾不应获得管理职责");
  }
  const active = state === "active";
  await request(page, event.path + "/activities", "GET", active ? 200 : 404);
  const home = await request(page, event.path + "/home", "GET", active ? 200 : 404);
  if (!active) return;
  check(home.event_id === event.id && home.poster.title === event.title, "成员主页串场");
  check(home.profile.state === "empty", "入场后不应自动创建画像");
  check(home.recommend.state === "locked", "未发布画像不能使用推荐");
  check((await identity(page)) === id, "入场后登录身份发生了变化");
}
