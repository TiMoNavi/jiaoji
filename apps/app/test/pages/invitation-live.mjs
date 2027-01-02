/**
 * 可选的真实联调。先用 E2E_KEEP=1 保留本机服务，再按同一地址启动前后站。
 * E2E_ORIGIN=http://127.0.0.1:14772  API_ORIGIN=http://127.0.0.1:14200
 * node apps/app/test/pages/invitation-live.mjs
 * 每个宽度使用两个新虚构账号、两个独立活动，不操作其他联调数据。
 */
import { closeSubmitted } from "./invitation-progress.mjs";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import { fillRegistrationContact } from "./registration.mjs";
import {
  approve,
  check,
  checkOrigins,
  identity,
  LiveFailure,
  mockLogin,
  prepare,
  refuseOrdinaryJoin,
  site,
  verifyStanding,
} from "./invitation-live-api.mjs";

const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const workspace = (page) => page.locator(".ui-as-app,main.mh");
const newHint = () => "paper-" + randomUUID().slice(0, 14);
const isMock = (url) => url.origin + url.pathname === mockLogin;
const onSite = (path) => (url) => url.origin === site && url.pathname === path;
let phase = "检查本机地址";
let width = 0;
const trace = [];
function navigationLabel(value) {
  const url = new URL(value);
  if (isMock(url)) return "mock";
  if (url.origin !== site) return "unexpected";
  if (url.pathname.startsWith("/e/")) return "invite";
  return (
    ["/api/auth/login", "/api/auth/callback", "/register", "/events"].find(
      (p) => p === url.pathname,
    ) ?? "site"
  );
}

async function localOnly(context, health) {
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === site || isMock(url)) return route.continue();
    health.blocked = true;
    return route.abort("blockedbyclient");
  });
  await context.routeWebSocket("**/*", (socket) => {
    if (new URL(socket.url()).origin === "ws://127.0.0.1:14772") {
      socket.connectToServer();
      return;
    }
    health.blocked = true;
    return socket.close();
  });
}

function monitor(page, health) {
  page.on("response", (r) => {
    if (r.request().isNavigationRequest())
      trace.push([r.status(), navigationLabel(r.url())].join(" "));
  });
  page.on("requestfailed", (r) => {
    if (r.isNavigationRequest()) trace.push("failed " + navigationLabel(r.url()));
  });
  page.on("pageerror", () => {
    health.exception = true;
  });
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin !== site && !isMock(url)) health.blocked = true;
    if (request.isNavigationRequest()) {
      trace.push("go " + navigationLabel(request.url()));
      if (
        url.pathname === "/chat" ||
        (url.pathname === "/start" && !url.searchParams.has("code"))
      ) {
        health.interview = true;
      }
    }
    if (url.pathname === "/api/me/onboarding" && request.method() !== "GET") {
      health.interview = true;
    }
  });
}

async function isolated(browser, exercise) {
  const context = await browser.newContext({
    viewport: { width, height: width === 390 ? 844 : 900 },
    isMobile: width === 390,
    hasTouch: width === 390,
    reducedMotion: "reduce",
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
    serviceWorkers: "block",
  });
  try {
    const health = {};
    await localOnly(context, health);
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    page.setDefaultNavigationTimeout(90_000);
    monitor(page, health);
    const result = await exercise(page);
    check(!health.blocked, "浏览器尝试访问本机联调地址以外的服务");
    check(!health.exception, "页面运行异常，请检查对应步骤");
    check(!health.interview, "邀请流程不应转到访谈或写入画像资料");
    return result;
  } finally {
    await context.close();
  }
}

async function chooseAccount(page, hint) {
  // 登录前有一个短暂的 /start 中转页，等待最终页内容，避免把中转页的取消当成失败。
  phase = "等待模拟登录选择";
  await page.getByRole("link", { name: "以测试用户 alice 登录" }).waitFor();
  check(isMock(new URL(page.url())), "没有到达预定的本机模拟登录页");
  phase = "选择虚构账号";
  // 模拟登录页只列两个固定账号。用它支持的 login_hint 选择本轮的虚构用户。
  await page.evaluate(
    ({ hint, mockLogin }) => {
      const url = new URL(window.location.href);
      if (url.origin + url.pathname !== mockLogin) return;
      url.searchParams.set("login_hint", hint);
      window.location.assign(url.href);
    },
    { hint, mockLogin },
  );
}

async function register(page, host) {
  phase = "新账号等待注册页，确认称呼、联系方式和两项协议";
  await page.waitForURL(onSite("/register"), { waitUntil: "domcontentloaded" });
  await page.getByPlaceholder("名字或昵称").fill(host ? "纸桥主办" : "纸桥来宾");
  await button(page, "下一步").click();
  await fillRegistrationContact(page);
  const submit = button(page, "完成注册");
  await submit.waitFor();
  check(await submit.isDisabled(), "未勾选协议时不能直接注册");
  const agreements = page.locator('input[type="checkbox"]');
  await agreements.nth(1).waitFor({ state: "attached" });
  check((await agreements.count()) === 2, "注册页应有两项协议");
  for (const box of await agreements.all()) await box.check();
  await submit.click();
}

async function enterLogin(page, event, hint, label) {
  phase = "访客打开原邀请，点击" + label;
  await page.goto(site + event.invitation);
  await page.getByRole("heading", { name: event.title, exact: true }).waitFor();
  await button(page, label).click();
  await chooseAccount(page, hint);
}

async function backToInvite(page, event) {
  await page.waitForURL(onSite(event.invitation), { waitUntil: "domcontentloaded" });
  // 原邀请可能已弹出报名或核验对话框，背景标题此时不在可访问性树里。
  await page.locator("h1").filter({ hasText: event.title }).waitFor();
  check((await workspace(page).count()) === 0, "确认入场前不应出现活动工作台");
}

function watchEntry(page, event) {
  const gate = { allowed: false, early: false, loaded: false };
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin !== site || !url.pathname.startsWith(event.path + "/")) return;
    const path = url.pathname.slice(event.path.length);
    if (!/^\/(home|activities|notifications|members|posts|photos)(\/|$)/.test(path)) return;
    if (!gate.allowed) gate.early = true;
    if (path === "/home" && request.method() === "GET") gate.loaded = true;
  });
  return gate;
}

async function entered(page, event, id, gate) {
  const main = page.locator('main.mh[data-event-id="' + event.id + '"]');
  await main.getByRole("heading", { name: event.title, exact: true }).waitFor();
  await main.locator(".mh-guide").waitFor();
  const assistant = main.locator(".mh-profile + .mh-find");
  await assistant.getByText("活动助手", { exact: true }).waitFor();
  check(
    (await assistant.innerText()).includes("发布画像后还能找人和看人"),
    "未发布时只开放活动问题",
  );
  check(!gate.early && gate.loaded, "报名确认和审批通过前不能请求本场内部资料");
  check((await main.locator('a[href^="/organizer/"]').count()) === 0, "参加者出现管理入口");
  check(page.url() === site + event.invitation, "入场后没有回到原活动");
  await verifyStanding(page, event, id, "active");
}

async function approval(page, event, hint) {
  const gate = watchEntry(page, event);
  await enterLogin(page, event, hint, "申请参加");
  await register(page, false);
  phase = "注册后回到原邀请，等待本人确认报名";
  await backToInvite(page, event);
  const confirmation = page.getByRole("dialog", { name: "报名参加" });
  await button(confirmation, "申请参加").waitFor();
  const id = await identity(page);
  await verifyStanding(page, event, id, null);
  phase = "提交报名，检查待审时只能查看进度";
  await button(confirmation, "申请参加").click();
  await page.getByText("申请已提交", { exact: true }).waitFor();
  await closeSubmitted(page);
  const pending = button(page, "待审核 · 查看申请");
  await pending.waitFor();
  await page.reload();
  await pending.waitFor();
  await backToInvite(page, event);
  await verifyStanding(page, event, id, "pending");
  phase = "主办方通过申请，参加者刷新进度并直接入场";
  await approve(event, id);
  gate.allowed = true;
  await pending.click();
  const progress = page.getByRole("dialog", { name: "报名进度" });
  await button(progress, "刷新进度").click();
  await entered(page, event, id, gate);
  return id;
}

async function roster(page, event, hint, id) {
  const gate = watchEntry(page, event);
  await enterLogin(page, event, hint, "核对名单并报名");
  phase = "老账号登录后返回第二场，普通报名不能代替核验";
  await backToInvite(page, event);
  const form = page.getByRole("dialog", { name: "名单核验" });
  await form.getByText(/直接入场/).waitFor();
  check((await identity(page)) === id, "重登的账号与第一场不同");
  check(
    (await page.getByRole("button", { name: /^(报名|申请参加)$/, includeHidden: true }).count()) ===
      0,
    "仅名单场次不能显示普通报名",
  );
  await refuseOrdinaryJoin(page, event);
  await verifyStanding(page, event, id, null);
  phase = "名单错码不入场，也不预填本人资料";
  await form.getByPlaceholder("学号").fill(event.ticket.student);
  const secret = form.getByPlaceholder("核验码");
  await secret.fill(event.ticket.secret + "-invalid");
  await button(form, "核验").click();
  await form.getByText(/没有核对上/).waitFor();
  check((await form.getByLabel("姓名").count()) === 0, "错码后出现了预填资料");
  check((await workspace(page).count()) === 0, "错码后出现了活动工作台");
  await verifyStanding(page, event, id, null);
  phase = "正确核验后关闭弹窗，检查进入第二场且没有强制画像";
  await secret.fill(event.ticket.secret);
  await button(form, "核验").click();
  await form.getByText(/已入场/).waitFor();
  gate.allowed = true;
  await button(form, "关闭").click();
  await entered(page, event, id, gate);
}

async function run(browser, host) {
  phase = "本机主办方登录";
  await host.goto(site + "/api/auth/login?return_to=/events");
  await chooseAccount(host, newHint());
  await register(host, true);
  phase = "注册主办方，准备审批场";
  await host.waitForURL(onSite("/events"), { waitUntil: "domcontentloaded" });
  await identity(host);
  const invite = await prepare(host, "approval");
  const hint = newHint();
  const id = await isolated(browser, (page) => approval(page, invite, hint));
  console.info("通过", width, "邀请注册、待审隔离、获批后无需画像即可入场");
  phase = "主办方准备仅名单场次和虚构核验码";
  const second = await prepare(host, "roster");
  await isolated(browser, (page) => roster(page, second, hint, id));
  console.info("通过", width, "老账号重登、仅名单拒绝普通报名和错码、正确核验入场");
}

async function main() {
  checkOrigins();
  phase = "启动本机 Chrome";
  const browser = await chromium.launch({
    headless: true,
    channel: process.env.CHROME_CHANNEL || "chrome",
    args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"],
  });
  try {
    for (width of [390, 1440]) await isolated(browser, (host) => run(browser, host));
  } finally {
    await browser.close();
  }
}

try {
  await main();
} catch (error) {
  const message =
    error instanceof LiveFailure
      ? error.message
      : error?.name === "TimeoutError"
        ? "等待超时，请核对本机服务和页面状态"
        : "执行失败，请检查本机浏览器、模拟登录和网关是否可用";
  // 原始浏览器报错可能含邀请参数、核验内容或回调信息。
  const category = error instanceof Error ? error.message : "";
  const marker = category.match(
    /net::ERR_[A-Z_]+|strict mode violation|Target closed|Execution context was destroyed|__name is not defined|Protocol error|Cannot read properties of undefined|Invalid URL|Target page, context or browser has been closed/,
  )?.[0];
  console.error(
    "邀请联调失败",
    width || "",
    phase,
    marker ?? "",
    trace.slice(-5).reverse().join(" "),
    message,
  );
  process.exitCode = 1;
}
