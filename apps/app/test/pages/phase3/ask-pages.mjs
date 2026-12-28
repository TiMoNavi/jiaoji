// node --import tsx apps/app/test/pages/phase3/ask-pages.mjs <仓库外目录> [390|1440|both]
// 只读空白与权限界面。沿用本机 Next，浏览器拦截所有示例 API，不启动监听、不提交对话。
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { origin } from "./backend.mjs";
import { outputFolder, viewports } from "./capture.mjs";
import {
  addSecond,
  allowMember,
  denyHistory,
  exercise,
  findPath,
  homePath,
  noAdmission,
  ownNeedsPath,
  record,
  teamOpening,
} from "./ask-fixtures.mjs";

const input = (scope) => scope.getByLabel("输入框", { exact: true });
const link = (page, name) => page.getByRole("link", { name, exact: true });
const action = (page, name) => page.getByRole("button", { name, exact: true });
const status = (page, text) => page.locator(".tp-chat [role=status]").filter({ hasText: text });

async function visit(state, route = findPath(state.id)) {
  const { page } = state;
  await page.goto(origin + route, { waitUntil: "domcontentloaded" });
  // 首屏交接时，隐藏的占位与正在接管的聊天区可能同时留在文档里。
  await page.waitForFunction(() => {
    const chats = document.querySelectorAll(".tp-chat");
    return chats.length === 1 && chats[0].checkVisibility({ visibilityProperty: true });
  });
  assert.equal(page.url(), origin + route);
}

async function pathOf(page, label, path) {
  const target = link(page, label);
  await target.waitFor();
  assert.equal(await target.getAttribute("href"), path);
  return target;
}

async function noMessages(page) {
  assert.equal(
    await page
      .locator(".tp-chat .pp-profile-tile,.tp-chat .pp-table,.tp-chat dialog[open]")
      .count(),
    0,
  );
  assert.equal(await page.locator('.tp-msg[data-from="me"]').count(), 0);
}

async function blocked(page) {
  await noMessages(page);
  assert.equal(await input(page).count(), 0);
  assert.equal(await page.locator(".find-direction,.find-star,.find-prompts").count(), 0);
  assert.equal(await action(page, "发送").count(), 0);
  const controls = page.locator(".tp-chat [role=status] :is(a,button)");
  for (const control of await controls.all()) {
    const valid = await control.evaluate((node) => {
      const { left, right, height } = node.getBoundingClientRect();
      return node.getClientRects().length === 1 && height >= 44 && left >= 0 && right <= innerWidth;
    });
    assert(valid, "状态提示里的按钮要完整、可触摸，不能拆行或超出屏幕");
  }
}

async function checkSky(page, member) {
  const sky = page.locator(".find-sky");
  await sky.locator(".ev-orb-core").waitFor();
  assert.equal(await sky.locator(".ev-orb-dot").count(), member ? 0 : 24);
  assert.equal(await sky.locator(".find-star").count(), member ? 1 : 0);
  assert.equal(await page.locator(".find-prompts button:enabled").count(), 3);
  if (!member) {
    await page.locator(".find-caption").filter({ hasText: "未向你开放本场名单" }).waitFor();
    return;
  }
  const star = action(sky, "查看" + member + "的主页");
  await star.locator("img").waitFor();
  assert.equal(await star.locator("span").textContent(), member);
}

async function available(page, home, mode, member) {
  const people = mode === "people";
  // 两个入口的首屏都有禁用的星球输入框，等当前入口的招呼出现后再检查。
  const chat = people
    ? page.locator('.find-planet[data-ready="true"]')
    : page.getByRole("region", { name: "活动问答", exact: true });
  await chat
    .locator(".tp-say")
    .filter({ hasText: people ? "我帮你找人" : home.poster.title })
    .waitFor();
  const box = input(chat);
  await box.waitFor();
  assert(await box.isEditable(), "输入框应可用");
  assert.equal(await box.inputValue(), "");
  const title = people ? "帮我找人" : "活动问答";
  assert.equal(await page.locator(".tp-chat-top h1").textContent(), people ? "星球找人" : title);
  assert.equal(await page.locator(".ui-as-bar__title").first().textContent(), title);
  assert.equal(await page.locator(".tp-chat .tp-msg").count(), 1);
  await noMessages(page);
  if (mode === "activity") {
    assert.equal(await page.locator(".find-planet,.find-direction,.tp-phrase").count(), 0);
    return;
  }
  const phase = home.phases.find((row) => row.id === home.current_phase);
  const direction = page.locator(".find-direction");
  assert.equal(await direction.locator("p span").textContent(), phase.label);
  assert.equal(
    await direction.getAttribute("title"),
    [home.poster.title, phase.label, phase.goal].join(" · "),
  );
  assert.equal(await direction.locator("strong").textContent(), home.poster.title);
  await pathOf(page, "回到刷卡片", `/discover?event=${home.event_id}&via=discover`);
  await checkSky(page, member);
}

async function locked(state) {
  const { page, index, id } = state;
  const label = index === 0 ? "去做画像" : "继续做画像";
  await visit(state);
  const destination = `/chat?from=find&event=${id}&via=talk`;
  const target = await pathOf(page, label, destination);
  await blocked(page);
  const other = await pathOf(page, "活动问答", findPath(id, "activity"));
  assert.equal(await link(page, "看推荐").count(), 0);
  assert(state.calls.includes(homePath(id)));
  if (index === 1) {
    await record(state, "draft", "未发布 · 从当前草稿继续");
    return;
  }
  await record(state, "locked", "对话找人直链 · 先完成并发布画像");
  await other.click();
  await page.waitForURL(origin + findPath(id, "activity"));
  await available(page, state.home, "activity");
  await record(state, "activity", "没有画像也可以问活动安排");
  await (await pathOf(page, "帮我找人", findPath(id))).click();
  assert(!state.calls.includes(ownNeedsPath(id)), "尚未进入画像时不读取本场需要");
  await target.click();
  await page.waitForURL(origin + destination);
  const welcome = page.locator("[data-interview-step=welcome]");
  await welcome.getByRole("button", { name: "接着聊", exact: true }).waitFor();
  await welcome.getByRole("button", { name: "以后再说", exact: true }).waitFor();
  assert(state.calls.includes("/api/me/profile/first-step?event_id=" + id));
  assert(state.calls.includes(ownNeedsPath(id)), "画像入口应核对本人的本场需要");
  await record(state, "profile", "从对话进入本场画像制作 · 尚未提交资料");
}

async function greeting(state) {
  const { page, home, id } = state;
  await visit(state, "/find");
  await available(page, home, "people");
  await pathOf(page, "活动问答", findPath(id, "activity"));
  assert.equal(await link(page, "为队伍找人").count(), 0);
  await record(state, "empty", "已发布 · 开发时段的空白找人页");
}

async function keyboard(state) {
  const { page, viewport } = state;
  await action(page, "放大星球").waitFor();
  if (viewport.width === 390) await page.setViewportSize({ width: 390, height: 440 });
  await page.waitForFunction(() => {
    const nodes = [".find-sky .ev-orb-core", ".find-hello .tp-say", ".find-question input"];
    return nodes.every((selector) => {
      const box = document.querySelector(selector)?.getBoundingClientRect();
      return (
        box &&
        box.width > 0 &&
        box.height > 0 &&
        box.top >= 0 &&
        box.bottom <= window.innerHeight + 1
      );
    });
  });
  await record(
    state,
    "keyboard",
    viewport.width === 390
      ? "软键盘占位模拟 · 星球收小，招呼与输入框同时可见"
      : "输入问题 · 点星球可恢复大小",
  );
  if (viewport.width === 390) {
    await page.setViewportSize({ width: 390, height: viewport.height });
  }
  await action(page, "放大星球").click();
  await page.locator('.find-planet[data-compact="false"]').waitFor();
}

async function team(state) {
  const { page, home, id } = state;
  teamOpening(state);
  allowMember(state, id, "小桐");
  await visit(state);
  await available(page, home, "people", "小桐");
  await pathOf(page, "为队伍找人", `/discover?event=${id}&via=team`);
  const question = "想请教一下原型测试，谁做过类似的项目？";
  await input(page).fill(question);
  assert.equal(await input(page).inputValue(), question);
  assert(await action(page, "发送").first().isEnabled());
  await keyboard(state);
  assert.equal(await input(page).inputValue(), question);
  await record(state, "team", "本队仍有空位 · 找人问题已写好，尚未发送");
}

async function anotherEvent(state) {
  const { page, home } = state;
  const next = await addSecond(state);
  allowMember(state, home.event_id, "小桐");
  allowMember(state, next.event_id, "阿棠");
  await visit(state);
  await available(page, home, "people", "小桐");
  const before = state.calls.length;
  state.selected = next.event_id;
  await visit(state, findPath(next.event_id));
  await available(page, next, "people", "阿棠");
  assert(!(await page.locator(".find-sky").textContent()).includes("小桐"));
  const scope = state.calls.slice(before);
  assert(scope.includes(homePath(next.event_id)));
  assert(!scope.includes(homePath(home.event_id)));
  await pathOf(page, "活动问答", findPath(next.event_id, "activity"));
  if (state.viewport.width === 1440)
    await page
      .locator(".ui-as-side__feature > b")
      .filter({ hasText: next.poster.title })
      .first()
      .waitFor();
  const header = page.locator(".ui-as-bar,.tp-chat-top,.ui-as-side__feature,.tp-chat");
  for (const text of await header.allTextContents())
    assert(!text.includes(home.poster.title), "切场后仍显示上一场");
  const feature = page.locator(".ui-as-side__feature > b:visible");
  if (await feature.count()) assert.equal(await feature.first().innerText(), next.poster.title);
  await record(state, "another", "同时参加两场活动 · 定向打开纸桥漫游会");
}

async function ended(state) {
  const { page, id } = state;
  assert.equal(state.home.ended, true);
  await visit(state);
  await pathOf(page, "查看推荐记录", `/discover?event=${id}&via=history`);
  const old = await pathOf(page, "回看活动问答", findPath(id, "activity"));
  await blocked(page);
  await record(state, "ended", "活动结束 · 通过独立入口查看推荐记录");
  await old.click();
  await page.waitForURL(origin + findPath(id, "activity"));
  await page.locator(".tp-say").filter({ hasText: "已结束" }).waitFor();
  await blocked(page);
  assert.equal(await action(page, "重新聊").count(), 0);
  await record(state, "history", "活动问答只读 · 本机没有旧消息");
}

async function expired(state) {
  const { page, id, home } = state;
  const purpose = home.ended ? "activity" : "people";
  await denyHistory(state, purpose);
  await visit(state, findPath(id, purpose));
  await action(page, "重新核对").waitFor();
  assert(state.calls.includes(state.access));
  await blocked(page);
  if (home.ended) {
    assert.equal(await action(page, "重新聊").count(), 0);
    await record(state, "history-denied", "活动已结束 · 旧问答已无权查看");
    return;
  }
  const reset = action(page, "重新聊");
  await reset.waitFor();
  await record(state, "access", "旧找人记录不可再读 · 可重新核对或重新聊");
  await reset.click();
  await available(page, home, "people");
}

async function peopleClosed(state) {
  const { home, page, id } = state;
  home.assistants.people = false;
  if (state.index === 0) home.assistants.people_enabled = false;
  else home.recommend.via = home.recommend.action = "discover";
  await visit(state);
  await status(page, "暂未开放对话找人").waitFor();
  await blocked(page);
  if (state.index === 0) {
    assert.equal(await link(page, "去做画像").count(), 0);
    assert.equal(await link(page, "看推荐").count(), 0);
    await pathOf(page, "活动问答", findPath(id, "activity"));
    await record(state, "before-off", "尚未发布且主办方已关闭对话找人 · 可切换到活动问答");
    return;
  }
  await pathOf(page, "看推荐", `/discover?event=${id}&via=discover`);
  const other = await pathOf(page, "活动问答", findPath(id, "activity"));
  await record(state, "people-off", "主办方关闭对话找人 · 保留发现和活动问答");
  await other.click();
  await available(page, home, "activity");
  assert.equal(await link(page, "帮我找人").count(), 0);
}

async function activityClosed(state) {
  const { home, page, id } = state;
  home.assistants.activity = false;
  await visit(state, findPath(id, "activity"));
  await status(page, "暂未开放活动问答").waitFor();
  await blocked(page);
  await pathOf(page, "帮我找人", findPath(id));
  await record(state, "activity-off", "主办方关闭活动问答 · 对话找人独立开放");
}

async function unavailable(state) {
  const { home, page } = state;
  const original = home.assistants;
  home.assistants = null;
  await visit(state);
  await action(page, "重新核对").waitFor();
  await blocked(page);
  assert.equal(await action(page, "重新聊").count(), 0);
  await record(state, "recheck", "本场开关暂时无法确认 · 暂时隐藏对话");
  home.assistants = original;
  await action(page, "重新核对").click();
  await available(page, home, "people");
}

async function pending(state) {
  const { page } = state;
  await addSecond(state);
  noAdmission(state);
  await visit(state);
  await status(page, "暂时无法访问").waitFor();
  await blocked(page);
  await pathOf(page, "查看活动", "/events");
  assert(!state.calls.some((path) => path.endsWith("/home")), "不能偷换为另一场的入口");
  await record(state, "pending", "已参加另一场 · 此活动仍待审批", "本场待审的虚构用户");
}

const cases = [
  [0, locked],
  [1, locked],
  [2, greeting],
  [2, team],
  [2, anotherEvent],
  [2, pending],
  [0, peopleClosed],
  [2, peopleClosed],
  [2, unavailable],
  [2, activityClosed],
  [2, expired],
  [4, ended],
  [4, expired],
];

export async function reviewAsk(browser, viewport, folder) {
  const records = [];
  for (const [index, run] of cases)
    await exercise({ browser, viewport, folder, records }, index, run);
  return {
    source: "真实产品界面与虚构活动，只检查入口和权限。输入内容未发送，无模型回复。",
    viewport,
    records,
  };
}

async function main() {
  const [directory, width = "both"] = process.argv.slice(2);
  assert(["390", "1440", "both"].includes(width));
  const folder = await outputFolder(directory);
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
  try {
    for (const viewport of viewports) {
      if (width !== "both" && String(viewport.width) !== width) continue;
      const result = await reviewAsk(browser, viewport, folder);
      await writeFile(
        join(folder, "ask-" + viewport.width + ".json"),
        JSON.stringify(result, null, 2) + "\n",
      );
      console.info("找人与问答入口", viewport.width, result.records.length);
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
