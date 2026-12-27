// PAGE_TEST_EXAMPLE=1 node --import tsx apps/app/test/pages/phase3/guests-pages.mjs <仓库外目录> [390|1440|both]
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { EventPeople, PublicEvent } from "@jiaoji/schema";
import { openFixtures, origin } from "./backend.mjs";
import { outputFolder, sequence, shot, viewports } from "./capture.mjs";
import { eligibility, exercise, sample, site } from "./entrance-fixture.mjs";
import { eventFor } from "./events.mjs";
import { managementCase } from "./management-fixtures.mjs";
import { makeMedia } from "./media.mjs";
import { profileFor } from "./profiles.mjs";

const fallback = "/avatars/default-circle.png";
const internal = "折纸小满";
const button = (root, name) => root.getByRole("button", { name, exact: true });
const pathFor = (test) => "/api/invites/" + test.event.visitor.code;
const viewedPages = (ctx) =>
  ctx.calls.filter(({ path }) => /^\/api\/profiles\/.+\/page$/.test(path));

function person(display_name, handle, has_profile = true, role = "member") {
  return { display_name, handle, has_profile, role, joined_at: "2031-09-15T07:30:00.000Z" };
}

function names() {
  const guests = [person("河岸创客社", "makers-club", true, "organizer")];
  for (const kind of ["rich", "simple", "long"]) {
    const { owner } = profileFor(kind);
    guests.push(person(owner.displayName, owner.handle));
  }
  const first = ["林", "叶", "何", "余", "孟", "宁", "乔"];
  const last = ["小桥", "听雨", "知夏", "远帆"];
  first.forEach((surname, i) =>
    last.forEach((name, j) => {
      guests.push(person(surname + name, "river-" + i + "-" + j));
    }),
  );
  return guests;
}

function detailed(event, people_visibility) {
  const info = {
    ...event.info,
    highlights: [
      { title: "开放工作台", text: "和伙伴一起调试传感器，试一试不同的外壳。" },
      { title: "原型试用", text: "把作品交给第一次见到它的人，听听使用感受。" },
    ],
    agenda: [
      { time: "09:00", title: "组队交流与选题" },
      { time: "12:00", title: "原型搭建与联调" },
      { time: "15:00", title: "作品路演" },
    ],
    notes: ["请带好自己的电脑和充电器。", "使用工具前，先听现场工作人员讲解。"],
  };
  return PublicEvent.parse({ ...event, info, people_visibility });
}

export async function guestsCase(visibility = "public") {
  const event = await eventFor(2);
  event.visitor = detailed(event.visitor, visibility);
  event.member = detailed(event.member, visibility);
  const test = sample(event);
  const path = pathFor(test) + "/people";
  const items = names();
  const summary = test.member["/api/events"].joined[0];
  const total = summary.member_count;
  if (visibility === "public")
    test.guest[path] = EventPeople.parse({ visibility, visible: true, total, items });
  if (visibility !== "organizer") {
    const members = [...items, person(internal, "fold-april", false)];
    summary.member_count = members.length - 1;
    test.member[path] = EventPeople.parse({
      visibility,
      visible: true,
      total: summary.member_count,
      items: members,
    });
  }
  const profile = profileFor("simple");
  test.guest["/api/profiles/" + profile.owner.handle + "/page"] = { profile, viewer: "anyone" };
  return test;
}

async function record(ctx, key, title, selector) {
  const { page, folder, records } = ctx;
  if (ctx.failure) throw ctx.failure;
  const url = new URL(page.url());
  assert.equal(url.origin, site);
  assert(!ctx.localPoster, "海报不能包含本机地址");
  assert(
    !/(?:127\.0\.0\.1|localhost|[a-z]:\\|\bamber\b)/i.test(await page.locator("body").innerText()),
  );
  const name = "guests-" + key;
  const images = selector
    ? await sequence(page, folder, name, selector)
    : [await shot(page, folder, name)];
  records.push({
    path: url.pathname,
    title,
    role: ctx.signed ? "已登录的虚构用户" : "访客",
    images,
  });
}

async function frame(locator) {
  await locator.waitFor();
  await locator.evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
}

async function defaults(locator, size) {
  await locator.first().waitFor({ state: "attached" });
  await locator.evaluateAll((nodes) => Promise.all(nodes.map((n) => n.decode())));
  const valid = await locator.evaluateAll(
    (nodes, { src, size }) =>
      nodes.every(
        (n) =>
          n.tagName === "IMG" &&
          n.getAttribute("src") === src &&
          n.naturalWidth > 0 &&
          n.alt === "" &&
          n.offsetWidth === size &&
          n.offsetHeight === size &&
          n.draggable === false,
      ),
    { src: fallback, size },
  );
  assert(valid, "名单应显示原尺寸的默认圆头像");
}

async function visit(ctx, where = "") {
  const { page, test } = ctx;
  await page.goto(site + test.event.route + where, { waitUntil: "domcontentloaded" });
  await page
    .getByRole("heading", { level: 1, name: test.event.visitor.info.title })
    .first()
    .waitFor();
}

async function tab(ctx, id) {
  const { page } = ctx;
  await page.locator("#ev-tab-" + id).click();
  await page.locator("#ev-panel-" + id).waitFor();
}

async function invitation(ctx) {
  const { page, test } = ctx;
  const { total } = test.guest[pathFor(test) + "/people"];
  await visit(ctx);
  await page.waitForFunction(
    (n) => document.querySelector("#ev-tab-people em")?.textContent === String(n),
    total,
  );
  for (const name of ["活动简介", "活动亮点", "活动安排", "参与须知"]) {
    await page.getByRole("heading", { name, exact: true }).waitFor();
  }
  assert.equal(await page.locator(".ev-invite-code").innerText(), test.event.visitor.code);
  await record(ctx, "invitation", "公开邀请、海报与活动介绍", ".ev-about");
  for (const [id, title] of [
    ["plaza", "广场"],
    ["album", "相册"],
  ]) {
    await tab(ctx, id);
    const locked = page.getByRole("heading", { name: "报名入场后才能看" + title });
    await frame(locked);
    await record(ctx, id + "-locked", "入场前的" + title);
  }
  assert(!ctx.calls.some(({ path }) => path.startsWith("/api/events/")));
  await tab(ctx, "people");
}

async function publicList(ctx) {
  const { page, test } = ctx;
  const entries = test.guest[pathFor(test) + "/people"];
  const panel = page.locator(".ev-people");
  assert(entries.total > entries.items.length);
  assert.equal(await panel.locator("h2 em").innerText(), String(entries.total));
  const labels = panel.locator(".ev-orb-person");
  assert.equal(await labels.count(), entries.items.length);
  await defaults(labels.locator("img"), 24);
  assert(!(await panel.textContent()).includes(internal));
  await frame(panel);
  await record(ctx, "globe", "公开名单与参加人数");
  await button(panel, "名单").click();
  const list = panel.locator(".ev-people-list li");
  assert.equal(await list.count(), 30);
  await defaults(list.locator("img"), 28);
  assert.match(await list.first().innerText(), /主办方/);
  const visibleName = await list
    .first()
    .locator("span[title]")
    .evaluate((n) => n.scrollWidth <= n.clientWidth);
  assert(visibleName, "主办方名称不能被身份标签挤掉");
  await frame(panel.locator(".ev-people-list li").nth(3));
  await record(ctx, "list", "按报名顺序展示公开姓名");
  await button(panel, "展开全部 " + entries.items.length + " 人").click();
  assert.equal(await list.count(), entries.items.length);
  assert.deepEqual(viewedPages(ctx), []);
  const query = panel.getByRole("searchbox", { name: "按名字找人" });
  await query.fill(internal);
  await panel.getByText("没有叫“" + internal + "”的人", { exact: true }).waitFor();
  assert.equal(await list.count(), 0);
  await query.fill("林禾");
  assert.equal(await list.count(), 1);
  await frame(panel);
  await record(ctx, "search", "按名字筛选公开成员");
  await query.clear();
}

async function openCard(ctx, name) {
  const { page } = ctx;
  await button(page, "看 " + name + " 的简卡").click();
  const dialog = page.getByRole("dialog", { name: name + " 的简卡" });
  await dialog.waitFor();
  assert.equal(await dialog.locator("h3").innerText(), name);
  return dialog;
}

async function closeCard(dialog) {
  await button(dialog, "关闭").click();
  await dialog.page().locator(".ev-person").waitFor({ state: "detached" });
}

async function cards(ctx) {
  const { page, test, avatar } = ctx;
  const { owner, facts } = test.profile;
  const src = owner.avatar.src;
  let loads = 0;
  const mediaId = "23c01d4a-32de-49dd-84d9-05894824b559";
  const next = src.replace(owner.avatar.mediaId, mediaId);
  await page.route(
    (url) => url.href === site + src || url.href === site + next,
    (route) => {
      loads++;
      return route.fulfill({
        contentType: "image/png",
        headers: { "Cache-Control": "private, no-store" },
        body: route.request().url() === site + src ? avatar : Buffer.from("unavailable"),
      });
    },
  );
  const dialog = await openCard(ctx, owner.displayName);
  const tagline = facts.find((f) => f.block === "cover").text;
  await dialog.getByText(tagline, { exact: true }).waitFor();
  const link = dialog.getByRole("link", { name: "看完整主页" });
  assert.equal(await link.getAttribute("href"), "/p/" + owner.handle);
  await dialog.locator("header img").evaluate((n) => n.decode());
  assert.equal(await dialog.locator("header img").getAttribute("src"), src);
  await record(ctx, "card", "公开简卡显示本人已授权的虚构头像");
  await closeCard(dialog);
  assert.equal(viewedPages(ctx).length, 1);

  // 新授权的地址故意损坏，避免 Chrome 在同一文档里重用首张已解码的图片。
  test.guest[test.pagePath].profile.owner.avatar = { ...owner.avatar, src: next, mediaId };
  const retry = await openCard(ctx, owner.displayName);
  await retry.getByText(tagline, { exact: true }).waitFor();
  await retry.locator('header img[src="' + fallback + '"]').waitFor();
  await defaults(retry.locator("header img"), 60);
  assert.equal(loads, 2);
  await record(ctx, "expired-photo", "授权图片加载失败，回退默认头像");
  await closeCard(retry);
  const second = await openCard(ctx, profileFor("simple").owner.displayName);
  await second.locator("header p").waitFor();
  await defaults(second.locator("header img"), 60);
  assert(!(await second.innerText()).includes(tagline));
  await record(ctx, "no-photo", "这份公开主页未提供头像");
  await closeCard(second);
  assert.equal(viewedPages(ctx).length, 3);
}

async function publicGuests(ctx) {
  await invitation(ctx);
  await publicList(ctx);
  await cards(ctx);
  ctx.failures.set(ctx.test.pagePath, 404);
  const revoked = await openCard(ctx, ctx.test.profile.owner.displayName);
  await revoked.locator(".ev-person-note").filter({ hasText: "只能看到名字" }).waitFor();
  await defaults(revoked.locator("header img"), 60);
  assert.equal(await revoked.getByRole("link").count(), 0);
  assert.equal(viewedPages(ctx).length, 4);
  await record(ctx, "revoked", "公开主页撤回后不复用上一次的头像和入口");
}

async function protectedNames(ctx) {
  const { page, test, signed } = ctx;
  const path = pathFor(test) + "/people";
  if (signed) {
    eligibility(test, "pending");
    test.member[pathFor(test)].people_visibility = "organizer";
  }
  await visit(ctx, "#people");
  const panel = page.locator(".ev-people");
  const message = signed ? "参加者名单只有主办方能看" : "名单仅限已入场成员查看";
  await panel.getByText(message, { exact: true }).waitFor();
  await frame(panel);
  assert.equal(await panel.locator(".ev-orb-person, .ev-people-list, img").count(), 0);
  assert.equal(await page.locator("#ev-tab-people em").count(), 0);
  await record(
    ctx,
    signed ? "approval" : "private",
    signed ? "待审批也不能读取主办方名单" : "未入场不能读取成员名单",
  );
  assert(!ctx.calls.some((row) => row.path === path));
  assert.deepEqual(viewedPages(ctx), []);
}

async function noNames(ctx) {
  const { page, test } = ctx;
  const path = pathFor(test) + "/people";
  test.guest[path].items = [];
  await visit(ctx, "#people");
  const panel = page.locator(".ev-people");
  await panel.getByText("暂时没有可查看的公开成员", { exact: true }).waitFor();
  await frame(panel);
  assert.equal(await panel.locator("h2 em").innerText(), String(test.guest[path].total));
  assert.equal(await panel.locator("img,button").count(), 0);
  await record(ctx, "hidden", "有报名人数，尚无公开的成员姓名");
  assert.deepEqual(viewedPages(ctx), []);
}

async function memberGuest(ctx) {
  const { page, test } = ctx;
  await page.goto(site + test.event.route);
  await button(page.locator("main.mh"), "参加者").click();
  const panel = page.locator(".ev-people");
  await button(panel, "名单").click();
  const query = panel.getByRole("searchbox", { name: "按名字找人" });
  await query.fill(internal);
  await button(panel, "看 " + internal + " 的简卡").waitFor();
  await defaults(panel.locator(".ev-people-list img"), 28);
  assert.equal(await panel.locator(':is(button,[role="button"]) button').count(), 0);
  await frame(panel);
  await record(ctx, "insider", "同场可以按名字找到没发布画像的成员");
  const dialog = await openCard(ctx, internal);
  await dialog.locator(".ev-person-note").filter({ hasText: "只能看到名字" }).waitFor();
  await defaults(dialog.locator("header img"), 60);
  assert.equal(await dialog.getByRole("link").count(), 0);
  await record(ctx, "name-only", "未发布者仅展示名字");
  assert.deepEqual(viewedPages(ctx), []);
}

async function organizer(ctx) {
  const { page, test } = ctx;
  await page.goto(site + "/organizer/" + test.event.home.event_id);
  const rows = page.locator("#event-members .ap-members li");
  await defaults(rows.locator("img.ap-avatar"), 36);
  const members = test.member["/api/events/" + test.event.home.event_id + "/members"];
  assert.equal(await rows.count(), members.items.length);
  await frame(rows.nth(2));
  await record(ctx, "organizer", "主办方管理成员");
  assert.deepEqual(viewedPages(ctx), []);
}

export async function reviewGuests(browser, fixtures, viewport, folder) {
  assert.equal(origin, site, "仅允许本机示例域名");
  const media = await makeMedia(browser);
  const avatar = media.get(profileFor("rich").owner.avatar.src);
  assert(avatar);
  const records = [];
  const scope = { browser, fixtures, viewport, folder, avatar, records };
  await exercise(scope, await guestsCase(), false, publicGuests);
  await exercise(scope, await guestsCase(), false, noNames);
  await exercise(scope, await guestsCase("members"), false, protectedNames);
  await exercise(scope, await guestsCase("organizer"), true, protectedNames);
  await exercise(scope, await guestsCase("members"), true, memberGuest);
  const managed = await managementCase("hackathon");
  await exercise(scope, managed.test, true, organizer);
  return { source: "本机虚构的活动、账号与插画头像。未连接真实用户或模型。", viewport, records };
}

async function run() {
  const [directory, width = "both"] = process.argv.slice(2);
  assert.equal(origin, site, "请设置 PAGE_TEST_EXAMPLE=1");
  assert(["390", "1440", "both"].includes(width));
  const folder = await outputFolder(directory);
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
  try {
    const fixtures = await openFixtures(browser);
    try {
      for (const viewport of viewports) {
        if (width !== "both" && String(viewport.width) !== width) continue;
        const result = await reviewGuests(browser, fixtures, viewport, folder);
        await writeFile(
          join(folder, "guests-" + viewport.width + ".json"),
          JSON.stringify(result, null, 2) + "\n",
        );
        console.info("公开邀请、成员名单和简卡", viewport.width, result.records.length);
      }
    } finally {
      fixtures.close();
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run();
