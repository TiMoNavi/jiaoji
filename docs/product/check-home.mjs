import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const home = new URL("./wireframes/index.html", import.meta.url);
const mechanisms = readFileSync(new URL("./mechanisms.md", import.meta.url), "utf8");
const scenarios = readFileSync(new URL("./scenarios.md", import.meta.url), "utf8").split(/\r?\n/);
const names = ["日程", "签到", "组队", "作品", "投票", "打卡", "抽奖", "广场"];
const modal = "#venue-modal[open]";

function sample(line) {
  const [link, button, ...cells] = line.split("|").slice(1, -1).map((cell) => cell.trim());
  const hash = link.match(/(#[^)]+)/)[1];
  const story = scenarios.find((line) => line.startsWith("| " + link + " |"));
  assert.ok(story, hash);
  const [, goal, steps, action] = story.split("|").slice(1).map((cell) => cell.trim());
  assert.equal(button, action, hash);
  const find = cells.pop();
  assert.equal(cells.length, names.length, hash);
  const slots = cells.flatMap((cell, index) => {
    if (cell === "—") return [];
    const style = cell.startsWith("**") ? "hot" : cell.startsWith("待 · ") ? "later" : "";
    const label = cell.replaceAll("**", "").replace(/^待 · /, "");
    if (style === "later") assert.match(label, /\d{2}:\d{2}/, hash);
    return [{ index, name: names[index], style, label }];
  });
  return { hash, button, find, slots, goal, steps };
}

const rows = mechanisms.split(/\r?\n/).filter((line) => /^\| \[[HSCFPX]·\d /.test(line)).map(sample);
assert.equal(new Set(rows.map(({ hash }) => hash)).size, 30);
assert.equal(rows.reduce((n, row) => n + row.slots.length, 0), 110);

async function verifyHome(page, row) {
  await page.goto(home.href + row.hash);
  await page.locator('[data-phase="' + row.hash.split("/").at(-1) + '"][aria-current]').waitFor();
  assert.equal(await page.locator(".main-action").textContent(), row.button, row.hash);
  assert.equal(await page.locator("#quest").textContent(), row.goal, row.hash);
  const steps = await page.locator(".steps li").allInnerTexts();
  assert.equal(steps.length, 3, row.hash);
  assert.equal(steps.map((step) => step.replace(/ ↗$/, "")).join(" → "), row.steps, row.hash);
  assert.ok((await page.locator(".find small").textContent()).startsWith(row.find), row.hash);
  assert.equal(await page.locator(".tools :disabled, .tools .off").count(), 0, row.hash);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), row.hash);
  const buttons = await page.locator(".tools button").evaluateAll((elements) => elements.map((el) => ({
    index: Number(el.dataset.slot),
    name: el.querySelector("b").textContent,
    style: el.className,
    label: el.querySelector("span").textContent,
  })));
  assert.deepEqual(buttons, row.slots, row.hash);
}

async function checkDestination(page, target, expected, activity) {
  await target.click();
  if (expected) {
    const dialog = page.locator(modal);
    assert.ok((await dialog.innerText()).includes(expected), page.url());
    await dialog.locator("[data-close]").click();
  } else {
    if (activity) {
      const name = { 作品: "项目看板", 投票: "比赛" }[activity] || activity;
      await page.getByRole("heading", { name, exact: true }).waitFor();
    }
    await page.getByRole("link", { name: "活动首页", exact: true }).click();
  }
  await page.locator(".main-action").waitFor();
}

async function walk(page, row) {
  await verifyHome(page, row);
  const popups = { "玩破冰问答": "破冰问答", "处理 2 个请求": "认识请求", "填写反馈": "这节课怎么样" };
  await checkDestination(page, page.locator(".main-action"), popups[row.button]);
  for (const { index, style, label, name } of row.slots) {
    const button = page.locator('[data-slot="' + index + '"]');
    await checkDestination(page, button, style === "later" ? label : "", name);
  }
}

async function play(page) {
  const dialog = page.locator(modal);
  const turn = (name) => dialog.getByRole("button", { name, exact: true }).click();
  const prompt = dialog.locator("h3");
  await page.getByRole("button", { name: "玩破冰问答" }).click();
  const seen = new Set();
  for (let i = 0; i < 3; i++) {
    const first = await prompt.innerText();
    seen.add(first);
    await turn("换朋友回答");
    assert.equal(await prompt.innerText(), first);
    await turn("看看追问");
    assert.notEqual(await prompt.innerText(), first);
    await turn("看原题");
    assert.equal(await prompt.innerText(), first);
    await turn("换一题");
  }
  assert.equal(seen.size, 3);
  await turn("返回活动");
  assert.ok(await page.locator(".main-action:focus").isVisible());
}

async function checkParty(page) {
  await page.goto(home.href + "#P/2/stage/icebreak");
  await play(page);
  await page.locator(".steps [data-checkin]").click();
  await page.locator('a[href="#P/3"]').click();
  await page.locator('#action button[type="submit"]').click();
  await page.getByRole("link", { name: "回到破冰问答" }).click();
  assert.equal(await page.locator('[data-slot="1"] span').innerText(), "已签到");
  assert.match(await page.locator(".steps [data-checkin]").innerText(), /查记录/);
  await play(page);
  await page.locator('[data-slot="1"]').click();
  await page.getByText("签到 · 已签到", { exact: true }).waitFor();
  assert.equal(await page.locator('a[href="#P/3"]').count(), 0);
}

async function checkSwitches(page) {
  await page.goto(home.href + "#H/0");
  await page.locator('input[name="games"]').uncheck();
  await page.locator('input[name="contest"]').uncheck();
  await page.goto(home.href + "#H/6/stage/demo");
  assert.equal(await page.locator(".main-action").innerText(), "看作品");
  assert.doesNotMatch(await page.locator(".agenda").innerText(), /颁奖|抽奖/);
  assert.deepEqual(await page.locator(".tools b").allTextContents(), ["日程", "签到", "组队", "作品", "广场"]);
  await page.locator(".main-action").click();
  await page.getByRole("heading", { name: "项目看板", exact: true }).waitFor();
}

async function check(browser, width, height) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route(/^https?:/, (route) => {
    errors.push("线框不应发起网络请求");
    return route.abort();
  });
  for (const row of rows) await walk(page, row);
  await checkParty(page);
  await checkSwitches(page);
  assert.deepEqual(errors, []);
  await page.close();
  console.info(width + "×" + height + " 通过，30 个主按钮，110 个可见入口，130 个隐藏，签到前后破冰与关闭板块。");
}

const browser = await chromium.launch({ channel: "chrome" });
try {
  await check(browser, 390, 844);
  await check(browser, 1440, 900);
} finally {
  await browser.close();
}
