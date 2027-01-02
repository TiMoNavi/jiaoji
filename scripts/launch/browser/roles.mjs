import { names } from "../people.mjs";
import { insist, siteUrl } from "./settings.mjs";

const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const isLogin = (config, url) => url.origin + url.pathname === config.oidc;

async function blankPage(browser, config) {
  const mobile = config.viewport.width === 390;
  const context = await browser.newContext({
    viewport: config.viewport,
    isMobile: mobile,
    hasTouch: mobile,
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  context.setDefaultTimeout(30_000);
  context.setDefaultNavigationTimeout(90_000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: config.origin });
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if ([config.origin, config.storage].includes(url.origin) || isLogin(config, url))
      return route.continue();
    return route.abort("blockedbyclient");
  });
  await context.routeWebSocket("**/*", (socket) => {
    if (new URL(socket.url()).origin === config.origin.replace(/^http:/, "ws:")) {
      socket.connectToServer();
      return;
    }
    return socket.close();
  });
  return context.newPage();
}

async function visit(page, url) {
  const response = await page.goto(url.href, { waitUntil: "domcontentloaded" });
  insist(!response || response.ok(), "网页没有正常打开，请检查本机服务");
  return page;
}

async function selectAccount(page, config, role) {
  const registration = (url) => url.origin === config.origin && url.pathname === "/register";
  await page.waitForURL((url) => isLogin(config, url) || registration(url), {
    waitUntil: "domcontentloaded",
  });
  const url = new URL(page.url());
  if (isLogin(config, url)) {
    // 模拟登录页只列两位固定用户。沿用本次网页登录的全部参数，只指定虚构账号。
    await page.getByRole("link", { name: "以测试用户 alice 登录" }).waitFor();
    url.searchParams.set("login_hint", "l5-" + role);
    await visit(page, url);
  }
  return registration(siteUrl(config, page.url()));
}

async function signup(c, page, role) {
  await page.getByPlaceholder("名字或昵称").fill(names[role]);
  await button(page, "下一步").click();
  const choices = page.getByRole("group", { name: "联系方式类型" });
  await button(choices, "邮箱").click();
  await page.getByPlaceholder("填写邮箱").fill("harbor-" + role + "@example.invalid");
  await button(page, "下一步").click();
  const submit = button(page, "完成注册");
  await submit.waitFor();
  insist(await submit.isDisabled(), "尚未同意协议时应禁止注册");
  const agreements = page.getByRole("checkbox");
  insist((await agreements.count()) === 2, "请核对网页上的两项协议");
  for (const agreement of await agreements.all()) await agreement.check();
  if (role === "maker") {
    await c.shot(role, "02-register", "林禾填好称呼和邮箱，勾选隐私政策和服务条款，准备完成注册");
  }
  await submit.click();
  await page.waitForURL((url) => url.origin === c.origin && url.pathname !== "/register", {
    waitUntil: "domcontentloaded",
  });
}

async function read(page, config, path) {
  const url = siteUrl(config, path);
  insist(
    url.pathname.startsWith("/api/") && !url.pathname.startsWith("/api/auth/"),
    "只允许读取站内业务接口",
  );
  const response = await page.request.get(url.href, { maxRedirects: 0, timeout: 20_000 });
  try {
    insist(response.ok(), "只读接口返回 HTTP " + response.status());
    return await response.json();
  } finally {
    await response.dispose();
  }
}

function authentication(c, config) {
  const signedIn = new Set();
  async function register(role) {
    insist(role !== "guest", "访客应保持未登录");
    const page = await c.page(role);
    if (await selectAccount(page, config, role)) {
      insist(!config.existingOnly, "选样只能用已经在本轮登记的身份");
      await signup(c, page, role);
    }
    const user = await c.read(role, "/api/account/me");
    insist(user.display_name === names[role], "请核对本轮虚构账号与网页注册姓名");
    signedIn.add(role);
    return page;
  }
  async function login(role, returnTo = "/events") {
    insist(role !== "guest", "访客应保持未登录");
    const target = siteUrl(config, returnTo);
    if (signedIn.has(role)) return c.go(role, target);
    const start = new URL("/login", config.origin);
    start.searchParams.set("return_to", target.pathname + target.search + target.hash);
    await c.go(role, start);
    return register(role);
  }
  return { login, register };
}

export function roles(browser, config, entries) {
  const tabs = new Map();
  let active;
  const page = async (role) => {
    insist(Object.hasOwn(names, role), "请使用本轮虚构角色");
    if (!tabs.has(role)) tabs.set(role, blankPage(browser, config));
    active = await tabs.get(role);
    return active;
  };
  const c = {
    names,
    origin: config.origin,
    ai: config.ai,
    page,
    state: entries.state,
    save: entries.save,
    file: entries.file,
    issue: entries.issue,
    go: async (role, path) => visit(await page(role), siteUrl(config, path)),
    read: async (role, path) => read(await page(role), config, path),
    shot: async (role, id, caption, options = {}) => {
      const main = await page(role);
      const current = options.page ?? main;
      insist(current.context() === main.context(), "截图必须使用对应角色的浏览器窗口");
      active = current;
      await entries.record(entries.step, role, id, caption, current, options.fullPage);
    },
  };
  Object.assign(c, authentication(c, config));
  return { c, current: () => active };
}
