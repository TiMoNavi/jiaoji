/** 只用于 pnpm e2e 的本机网关和模拟登录，既不读现有账号，也不打印来往数据。 */
import { randomUUID } from "node:crypto";
import { check, checkOrigins, mockLogin, site } from "../../invitation-live-api.mjs";

export const button = (scope, name) => scope.getByRole("button", { name, exact: true });
export const label = (scope, name) => scope.getByText(name, { exact: true });
export const click = (scope, name) => button(scope, name).click();
const gateway = () => process.env.API_ORIGIN;
export const visit = (page, path) => page.goto(site + path, { waitUntil: "domcontentloaded" });
export const findUrl = (id) => "/discover?event=" + id + "&via=discover";
export const token = () => randomUUID().replaceAll("-", "").slice(0, 12);

export async function request(page, path, { method = "GET", body, inviteCode } = {}) {
  const url = new URL(path, gateway());
  check(url.origin === gateway() && url.pathname.startsWith("/api/"), "请使用本机联调接口");
  const response = await page.request.fetch(url.href, {
    headers: { Origin: site, ...(inviteCode ? { "X-Invite-Code": inviteCode } : {}) },
    method,
    data: body,
    maxRedirects: 0,
    timeout: 20000,
  });
  try {
    const status = response.status();
    const data = response.headers()["content-type"]?.includes("json")
      ? await response.json()
      : null;
    return { status, data };
  } finally {
    await response.dispose();
  }
}

async function limitNetwork(context) {
  const allowed = [site, new URL(mockLogin).origin];
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return allowed.includes(url.origin) ? route.continue() : route.abort();
  });
}

export async function createViewer(browser, width) {
  checkOrigins();
  const mobile = width === 390;
  const context = await browser.newContext({
    viewport: { width, height: mobile ? 844 : 970 },
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
    isMobile: mobile,
    hasTouch: mobile,
    serviceWorkers: "block",
  });
  await limitNetwork(context);
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.setDefaultNavigationTimeout(90000);
  return { context, page, request: (path, options) => request(page, path, options) };
}

async function signIn(page, hint) {
  await visit(page, "/api/auth/login?return_to=/events");
  await page.getByRole("link", { name: "以测试用户 alice 登录" }).waitFor();
  const url = new URL(page.url());
  check(url.origin + url.pathname === mockLogin, "未进入本机模拟登录");
  url.searchParams.set("login_hint", hint);
  await page.goto(url.href, { waitUntil: "domcontentloaded" });
  await page.waitForURL(site + "/register**");
}

async function register(person, resume) {
  const { page, contact, name } = person;
  await page.getByPlaceholder("名字或昵称").fill(name);
  await click(page, "下一步");
  const contactBox = page.getByPlaceholder("填写微信号");
  await contactBox.fill(contact);
  if (resume) {
    await contactBox.blur();
    await page.reload({ waitUntil: "domcontentloaded" });
    await contactBox.waitFor();
    check((await contactBox.inputValue()) === contact, "恢复的注册草稿不属于当前流程");
  }
  await click(page, "下一步");
  const agreements = page.locator('input[type="checkbox"]');
  await agreements.nth(1).waitFor({ state: "attached" });
  check((await agreements.count()) === 2, "注册协议数量有误");
  for (const box of await agreements.all()) await box.check();
  await click(page, "完成注册");
  await page.waitForURL(site + "/events");
}

export async function account(browser, width, name, resume = false) {
  const target = await createViewer(browser, width);
  const person = { ...target, name, contact: "sample" + token() };
  await signIn(person.page, "walk-" + token());
  await register(person, resume);
  const me = await person.request("/api/account/me");
  check(me.status === 200 && me.data.display_name === name, "注册后称呼丢失");
  const channels = await person.request("/api/me/contacts");
  check(
    channels.data.items.some((c) => c.value === person.contact),
    "本人联系方式未保存",
  );
  return { ...person, id: me.data.id };
}

export async function until(read, accept, message) {
  for (let i = 0; i < 55; i++) {
    const value = await read();
    if (accept(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(message);
}

export function exclude(value, ...items) {
  const output = JSON.stringify(value);
  for (const item of items) check(!output.includes(item), "发现不属于当前读者的内容");
}

export async function fits(page) {
  const ok = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth + 1,
  );
  check(ok, "页面超出窗口");
}

export async function portrait(browser, actor) {
  const { makeMedia } = await import("../media.mjs");
  const media = await makeMedia(browser);
  const avatar = media.values().next().value;
  check(avatar?.length && avatar.length < 256 * 1024, "示例头像大小不符合要求");
  const { status } = await actor.request("/api/me/avatar", { method: "PUT", body: avatar });
  check(status === 200, "虚构账号未能使用自选头像");
}
