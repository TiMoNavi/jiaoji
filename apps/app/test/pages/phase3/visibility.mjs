// node --import tsx apps/app/test/pages/phase3/visibility.mjs <仓库外目录> [390|1440|both]
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { ContactChannel, ContactCodeSettings } from "@jiaoji/schema";
import { fixtureFor, openFixtures, origin } from "./backend.mjs";
import { savePlainImage } from "./share-image.mjs";
import { outputFolder, reviewPage, shot, viewports } from "./capture.mjs";
import { eventFor } from "./events.mjs";

const button = (within, name) => within.getByRole("button", { name, exact: true });
const management = (page) => page.getByRole("dialog", { name: "公开与分享" });
const contact = "demo@example.invalid";
const contactId = "ec379904-b010-4944-9a5a-c97c403304a1";
const alternate = "c1c2841a-d57b-4163-96ca-64eb86d4087b";
const codeSettings = "/api/me/contact-qrs/settings";
const oldCode = { kind: "wechat", audience: "owner", legacy: true, revision: "original" };

function updateFeedback(route, state, pathname) {
  const request = route.request();
  const method = request.method();
  const body = method === "GET" ? {} : request.postDataJSON();
  state.calls.push({ method, pathname, body });
  if (method === "POST") state.answer[body.action] = true;
  if (method === "PUT") state.answer.willingness = body.willingness;
  return route.fulfill({ json: state.answer });
}

function updateContact(route, test, state) {
  const request = route.request();
  const method = request.method();
  const directory = test.member["/api/me/contacts"];
  if (method === "GET") return route.fallback();
  const suffix = method === "POST" ? "" : "/" + contactId;
  assert.equal(new URL(request.url()).pathname, "/api/me/contacts" + suffix);
  if (method === "DELETE") {
    directory.items = [];
    return route.fulfill({ status: 204 });
  }
  const input = request.postDataJSON();
  if (method === "POST") assert.equal(input.expected_user_id, test.member["/api/me"].id);
  else assert.equal(method, "PATCH");
  const item = ContactChannel.parse({ id: contactId, ...input });
  directory.items = [item];
  state.audiences.push(item.audience);
  return route.fulfill({ json: item });
}

function allowOldCode(route, test) {
  const settings = test.member[codeSettings];
  assert.equal(route.request().method(), "PATCH");
  assert.deepEqual(settings.items, [oldCode]);
  assert.deepEqual(route.request().postDataJSON(), {
    expected_user_id: settings.user_id,
    revision: oldCode.revision,
    audience: "connected",
  });
  settings.items = [{ ...oldCode, audience: "connected", legacy: false, revision: "updated" }];
  test.guest[test.contactPath].items = [{ kind: oldCode.kind }];
  return route.fulfill({ json: ContactCodeSettings.parse(settings) });
}

function withdraw(route, test) {
  const home = test.member["/api/me"];
  Object.assign(home, { profile_published_at: null, public_page: false, share_path: null });
  test.member["/api/me/profile/draft"].published_no = null;
  delete test.member[test.pagePath];
  delete test.guest[test.pagePath];
  delete test.guest[test.contactPath];
  return route.fulfill({ json: home });
}

async function interactiveFixture(page, test) {
  const state = {
    calls: [],
    audiences: [],
    answer: { willingness: "unknown", saved: false, copied: false, shared: false },
  };
  const { joined } = test.member["/api/events"];
  test.member[codeSettings].items.push(oldCode);
  joined.unshift({ ...joined[0], id: alternate, title: "另一场手作活动" });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (value) => {
          if (window.rejectCopy) throw new Error("未允许复制");
          window.copied = value;
        },
      },
    });
    Object.defineProperty(navigator, "share", {
      value: async () => {
        window.opened = true;
      },
    });
  });
  await page.route("**/api/**", (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (pathname.includes("/sharing")) return updateFeedback(route, state, pathname);
    if (pathname.startsWith("/api/me/contacts")) return updateContact(route, test, state);
    if (pathname === "/api/me/contact-qrs/wechat") return allowOldCode(route, test);
    if (pathname === "/api/me/profile" && request.method() === "DELETE")
      return withdraw(route, test);
    return route.fallback();
  });
  return state;
}

async function textContact(page, state) {
  const contacts = page.locator("ul.mp-contacts");
  await button(page, "添加联系方式").click();
  await page.locator(".mp-add").getByRole("combobox", { name: "类型" }).click();
  await page.getByRole("option", { name: "邮箱" }).click();
  await page.locator(".mp-add").getByLabel("联系方式", { exact: true }).fill(contact);
  await button(page.locator(".mp-add"), "添加").click();
  await contacts.getByText(contact).waitFor();
  await contacts.getByRole("combobox").click();
  await page.getByRole("option", { name: "所有登录用户可见" }).click();
  await button(page, "保存修改").click();
  assert.deepEqual(state.audiences, ["connected"]);
  await page.getByRole("checkbox", { name: /我同意已登录且有权查看主页的人/ }).check();
  await button(page, "保存修改").click();
  await contacts.getByText("所有登录用户可见").waitFor();
  await contacts.getByRole("combobox").click();
  await page.getByRole("option", { name: "只有我可见" }).click();
  await contacts.getByText("只有我可见").waitFor();
  return contacts;
}

async function contactOptions(page, test, state, folder) {
  const event = test.event.home.event_id;
  const codes = page.getByRole("region", { name: "二维码", exact: true });
  await page.goto(origin + "/me?event=" + event + "#contacts");
  const contacts = await textContact(page, state);
  await codes.getByText("以前上传的这张图还是只有自己能看。").waitFor();
  assert.deepEqual(test.member[codeSettings].items, [oldCode]);
  await button(codes, "让好友看到").click();
  await codes.getByText("微信二维码已改为好友可见").waitFor();
  const who = codes.getByRole("combobox", { name: "谁能看到微信二维码" });
  assert.equal(await who.innerText(), "好友可见");
  assert.equal(test.member[codeSettings].items[0].audience, "connected");
  await shot(page, folder, "profile-contacts");
  page.once("dialog", (dialog) => dialog.accept());
  await button(contacts, "删除").click();
  await button(page, "添加联系方式").waitFor();
  assert.deepEqual(state.audiences, ["connected", "public", "owner"]);
  await page.locator(".mp-tabs").getByText("我的画像").click();
  await button(page, "查看草稿").waitFor();
  assert.equal(new URL(page.url()).searchParams.get("event"), event);
}

async function feedback(page, test, state, folder) {
  const panel = management(page);
  await button(page, "管理公开与分享").click();
  await button(panel, "暂不回答").waitFor();
  assert.equal(await button(panel, "暂不回答").getAttribute("aria-pressed"), "true");
  const href = await panel.getByRole("link", { name: "核对草稿与公开设置" }).getAttribute("href");
  assert.equal(href, "/chat?event=" + test.event.home.event_id + "&step=review");
  for (const answer of ["不愿意", "暂不回答", "愿意"]) {
    await button(panel, answer).click();
    await panel.locator('button[aria-pressed="true"]').filter({ hasText: answer }).waitFor();
  }
  assert.deepEqual(
    state.calls.filter((row) => row.method === "PUT").map((row) => row.body),
    [{ willingness: "no" }, { willingness: "unknown" }, { willingness: "yes" }],
  );
  await shot(page, folder, "profile-public-choice");
  await button(panel, "关闭").click();
}

const actions = (state) =>
  state.calls.filter((row) => row.method === "POST").map((row) => row.body);

async function copyAndShare(page, test, state) {
  await page.evaluate(() => {
    window.rejectCopy = true;
  });
  await button(page, "复制主页链接").click();
  await page.getByText(/浏览器不允许分享/).waitFor();
  assert.deepEqual(actions(state), []);
  await page.evaluate(() => {
    window.rejectCopy = false;
  });
  await button(page, "分享主页链接").click();
  await page.getByText(/已打开系统分享/).waitFor();
  assert(await page.evaluate(() => window.opened));
  assert.deepEqual(actions(state), []);
  await button(page, "复制主页链接").click();
  await button(page, "已复制").waitFor();
  await button(page, "管理公开与分享").click();
  await management(page)
    .getByText(/已复制链接/)
    .waitFor();
  assert.equal(
    await page.evaluate(() => window.copied),
    origin + "/p/" + test.profile.owner.handle,
  );
  assert.deepEqual(actions(state), [
    { action: "copied", published_at: test.profile.meta.updatedAt },
  ]);
  await button(management(page), "关闭").click();
}

async function save(page, test, state, folder) {
  const download = await savePlainImage(page, button(page, "保存长图"));
  const bytes = await readFile(await download.path());
  assert.equal(bytes.readUInt32BE(16), 1080);
  assert(bytes.readUInt32BE(20) > 1080);
  await button(page, "核对保存和分享").click();
  const panel = management(page);
  assert.equal(actions(state).length, 1, "下载触发不等于本人确认保存");
  await button(panel, "我已保存长图").click();
  await panel.getByText(/已保存长图 · 未确认分享/).waitFor();
  await button(panel, "我确认已分享").click();
  await panel.getByText(/已保存长图 · 已分享/).waitFor();
  assert.deepEqual(
    actions(state),
    ["copied", "saved", "shared"].map((action) => ({
      action,
      published_at: test.profile.meta.updatedAt,
    })),
  );
  const path = "/api/match/events/" + test.event.home.event_id + "/sharing";
  assert(
    state.calls.every((row) => row.pathname === path + (row.method === "POST" ? "/actions" : "")),
  );
  await shot(page, folder, "profile-share-confirmed");
  await button(panel, "关闭").click();
}

async function revoke(page, folder) {
  await button(page, "取消发布").click();
  await button(page, "继续保留").click();
  await button(page, "保存长图").waitFor();
  await button(page, "取消发布").click();
  await shot(page, folder, "profile-withdrawal");
  await button(page, "确认取消发布").click();
  await page.getByText(/已取消发布。公开链接/).waitFor();
  const body = await page.locator(".mp").innerText();
  assert.match(body, /草稿 · 仅自己可见/);
  assert.doesNotMatch(body, /复制主页链接|保存长图|公开主页 ·/);
}

async function invalidEvent(page, state, test) {
  await page.goto(origin + "/me?event=" + contactId);
  await button(page, "管理公开与分享").click();
  await management(page)
    .getByText(/未记入其他活动/)
    .waitFor();
  assert.equal(await button(management(page), "愿意").count(), 0);
  await button(management(page), "关闭").click();
  const start = test.requests.length;
  await button(page, "复制主页链接").click();
  await button(page, "已复制").waitFor();
  const reads = test.requests.slice(start).filter((request) => request.path === test.pagePath);
  assert(
    reads.length && reads.every(({ signed }) => !signed),
    "分享时必须以未登录身份核对发布内容",
  );
  assert.equal(state.calls.length, 0);
  await button(page, "管理公开与分享").click();
  const panel = management(page);
  await panel.getByRole("combobox", { name: "反馈所属活动" }).click();
  await page.getByRole("option", { name: test.event.member.info.title }).click();
  await button(panel, "暂不回答").waitFor();
  assert.equal(new URL(page.url()).searchParams.get("event"), test.event.home.event_id);
  assert.deepEqual(actions(state), []);
  await button(panel, "关闭").click();
}

async function checkCleared(page, errors) {
  const stale = await page.evaluate(() => ({
    copied: !!window.copied,
    metadata: [
      ...document.querySelectorAll(
        'meta[property^="og:"],meta[name^="twitter:"],meta[name="description"]',
      ),
    ].map((item) => item.content),
    text: document.querySelector("main").innerText,
  }));
  assert.equal(stale.copied, false);
  assert.doesNotMatch(JSON.stringify(stale), /知遥|shiori|纸桥|default-circle|复制链接/);
  assert.deepEqual(
    errors.filter((line) => !line.includes("404")),
    [],
  );
}

async function revokedVisitor(browser, viewport, test, owner, folder) {
  const { page, errors } = await reviewPage(browser, viewport);
  const address = "/p/" + test.profile.owner.handle;
  try {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async () => {
            window.copied = true;
          },
        },
      });
    });
    await page.goto(origin + address);
    await button(page, "复制链接").waitFor();
    await button(page, "微信二维码，同意后可看").waitFor();
    assert.equal(await page.locator("#contact .qr-list img").count(), 0);
    await page.waitForFunction(
      (name) => document.title.includes(name),
      test.profile.owner.displayName,
    );
    assert.deepEqual(errors, []);
    await revoke(owner, folder);
    await button(page, "复制链接").click();
    await page.getByText("暂时没有可查看的画像").waitFor();
    await page.waitForFunction(() => document.title === "个人主页 · 交集");
    await checkCleared(page, errors);
    await shot(page, folder, "profile-visitor-revoked");
  } finally {
    await page.close();
  }
}

export async function verifyVisibility(browser, viewport, test, folder) {
  const options = { when: test.event.home.as_of, signed: true };
  const { page, errors } = await reviewPage(browser, viewport, options);
  try {
    const state = await interactiveFixture(page, test);
    await invalidEvent(page, state, test);
    await contactOptions(page, test, state, folder);
    await feedback(page, test, state, folder);
    await copyAndShare(page, test, state);
    await save(page, test, state, folder);
    await revokedVisitor(browser, viewport, test, page, folder);
    assert.deepEqual(errors, []);
    console.info(viewport.width, "本场反馈、联系方式、公开范围、完整长图和撤回通过");
  } finally {
    await page.close();
  }
}

async function main() {
  const [directory, width = "both"] = process.argv.slice(2);
  assert(["390", "1440", "both"].includes(width));
  const folder = await outputFolder(directory);
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
  try {
    const fixtures = await openFixtures(browser);
    try {
      const event = await eventFor(2);
      for (const viewport of viewports) {
        if (width !== "both" && Number(width) !== viewport.width) continue;
        const test = fixtureFor(event, "simple");
        fixtures.use(test);
        await verifyVisibility(browser, viewport, test, folder);
      }
    } finally {
      fixtures.close();
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
