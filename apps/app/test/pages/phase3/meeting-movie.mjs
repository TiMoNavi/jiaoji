// node --import tsx apps/app/test/pages/phase3/meeting-movie.mjs <仓库外目录> <仓库外证据目录> [390|1440|both]
// 两个独立浏览器会话使用同一批虚构人物。真实答复只从已核对的记录中读取。
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { eventId } from "../fixtures.mjs";
import { openFixtures } from "./backend.mjs";
import { outputFolder, ready, shot, viewports } from "./capture.mjs";
import { button, click, film, link, pause, show } from "./scenes/browser.mjs";
import { site } from "./scenes/stage.mjs";
import { readEvidence } from "./meeting-evidence.mjs";
import { meetingState, note, mailbox } from "./meeting-data.mjs";

const [directory, input, width = "both"] = process.argv.slice(2);
const sizes = viewports.filter((view) => width === "both" || String(view.width) === width);
assert(sizes.length, "屏宽请选择 390、1440 或 both。");
const data = await readEvidence(input);
const folder = await outputFolder(directory);
const discover = site + "/discover?event=" + eventId + "&via=discover";
const exact = (scope, text) => scope.getByText(text, { exact: true });
const dialog = (page, name) => page.getByRole("dialog", { name, exact: true });
const card = (page) => page.getByRole("article", { name: data.peer.name, exact: true });
const mail = (page) => page.locator('.mail-card[aria-current="true"]');

async function locked(page, state) {
  await page.goto(site + state.event.route);
  await page.locator(".mh-features .mh-locked").waitFor();
  await page.goto(discover);
  await exact(page, "先发布画像，再用推荐").waitFor();
  assert.equal(state.shown.size, 0);
  const resume = link(page, "继续做画像");
  assert.equal(
    await resume.getAttribute("href"),
    "/chat?from=find&event=" + eventId + "&via=discover",
  );
  // 访谈在前一段中完成。本段从上次离开的核对页继续，由本人再决定是否公开和发布。
  await page.evaluate(
    (key) => sessionStorage.setItem(key, "review"),
    "jiaoji-interview-step:" + data.owner.id + ":" + eventId,
  );
  await ready(page);
}

async function publish(page, state, snap) {
  await pause(page, 2000);
  await snap(page, "locked");
  await click(link(page, "继续做画像"));
  await exact(page, "发布前，逐条看一遍").waitFor();
  await pause(page, 1900);
  await snap(page, "review");
  const preview = button(page, "预览并发布");
  await show(page, preview, 1150);
  await click(preview);
  const panel = dialog(page, "预览与发布");
  const listed = panel.getByRole("checkbox", { name: /允许同场的人用 AI/ });
  await listed.waitFor();
  assert(await listed.isChecked());
  const share = panel.getByRole("checkbox", { name: /本次发布允许未登录访客打开主页/ });
  await show(page, share, 1000);
  await share.check();
  const submit = button(panel, "发布我的画像");
  await show(page, submit, 1750);
  await snap(page, "publication");
  await click(submit);
  await page.waitForURL(discover);
  await card(page).waitFor();
  assert(state.published);
}

function checkPaper(text) {
  const facts = data.chat.detail.page.facts;
  const titles = ["projects", "offers", "interests"].map(
    (kind) => facts.find((row) => row.block === kind).data.title,
  );
  const headline = facts.find((row) => row.block === "cover").data.headline;
  for (const copy of [data.peer.name, headline, ...titles])
    assert(text.includes(copy), "主页缺少本场发布内容");
  assert(!text.includes(data.need.rank[0].text));
  assert(!text.includes("@exchange.example.test"));
}

async function openPerson(page, state, target, id) {
  const before = state.lookups.length;
  await click(target);
  const panel = dialog(page, data.peer.name + "的画像");
  const paper = panel.locator(".profile-document");
  await paper.waitFor();
  assert(state.lookups.length > before && state.lookups.at(-1) === id);
  const text = await paper.innerText();
  checkPaper(text);
  assert.equal(await paper.locator("#contact").count(), 0);
  await button(panel, "想认识 TA").waitFor();
  return { text, panel };
}

async function turnPage(page, panel, snap) {
  const area = panel.locator(".paper-scroll");
  const parts = await area.evaluate((node) =>
    Math.ceil((node.scrollHeight - node.clientHeight) / (node.clientHeight * 0.8)),
  );
  assert(parts <= 8, "请重新检查完整主页的长度");
  for (let n = 1; n <= parts; n++) {
    await area.evaluate((node) =>
      node.scrollBy({ top: node.clientHeight * 0.8, behavior: "smooth" }),
    );
    await pause(page, 1600);
    await snap(page, "profile-card-" + (n + 1));
  }
}

async function discovery(page, state, snap) {
  const match = data.feed.items.find((item) => item.kind === "person").person;
  const row = card(page);
  await exact(row, match.reason).waitFor();
  await show(page, row, 2050);
  await snap(page, "discovery");
  const paper = await openPerson(page, state, row.locator(".jd-reason"), match.recommendation_id);
  await pause(page, 1800);
  await snap(page, "profile-card");
  await turnPage(page, paper.panel, snap);
  await click(button(paper.panel, "回到发现"));
  await paper.panel.waitFor({ state: "hidden" });
  const avatar = row.locator(".jd-summary img");
  await show(page, avatar, 1000);
  const again = await openPerson(page, state, avatar, match.recommendation_id);
  assert(again.text === paper.text, "头像和卡片应打开相同的完整主页");
  await pause(page, 1450);
  await snap(page, "profile-avatar");
  await click(button(again.panel, "回到发现"));
  await again.panel.waitFor({ state: "hidden" });
  return paper.text;
}

async function recruit(page, state, snap) {
  const teams = link(page, "队伍找人");
  await show(page, teams, 950);
  await click(teams);
  await exact(page, "从队伍找人").waitFor();
  const select = page.getByLabel("选择队伍缺口");
  await show(page, select, 1400);
  assert.equal(await select.locator('option[value="0"]').innerText(), data.group.gaps[0]);
  await Promise.all([
    page.waitForResponse((res) => new URL(res.url()).search === "?gap=0"),
    select.selectOption("0"),
  ]);
  const params = new URL(page.url()).searchParams;
  assert.equal(params.get("activity"), data.group.activity_id);
  assert.equal(params.get("team"), data.group.target_id);
  assert(state.gap && params.get("gap") === "0");
  const person = data.team.items.find((row) => row.kind === "person").person;
  await exact(card(page), person.reason).waitFor();
  await show(page, select, 1850, "start");
  await snap(page, "team");
  await show(page, card(page), 1450);
  await snap(page, "team-result");
  const talk = link(page, "对话找人");
  await show(page, talk, 950);
  await click(talk);
  await page.waitForURL(site + "/find?event=" + eventId);
}

async function ask(page, state, snap, paper) {
  const { chat, peer } = data;
  const input = page.getByLabel("输入框", { exact: true }).first();
  await input.fill(chat.query);
  await pause(page, 1700);
  await snap(page, "question");
  await click(button(page, "发送").first());
  const answer = exact(page, chat.reply);
  await answer.waitFor();
  await exact(page, chat.choice.args.question).waitFor();
  assert(state.thread);
  await show(page, answer, 2250);
  await snap(page, "reply");
  const person = page.getByRole("article", { name: "第 1 位 " + peer.name, exact: true });
  await show(page, person, 1800);
  assert((await person.locator(".pp-reason").innerText()).includes(peer.reason));
  await snap(page, "conversation");
  const opened = await openPerson(
    page,
    state,
    person.locator(".pp-tile-avatar"),
    peer.recommendation_id,
  );
  assert(opened.text === paper, "对话与发现页应打开相同的发布版");
  await pause(page, 1450);
  await snap(page, "profile-conversation");
  await click(button(opened.panel, "想认识 TA"));
}

async function pending(page, state, snap, label) {
  const row = mail(page);
  await exact(row, note).waitFor();
  await exact(row, label === "sent" ? "已发送" : "待处理").waitFor();
  const name = label === "sent" ? data.peer.name : data.owner.display_name;
  await exact(row, name).waitFor();
  assert(!state.accepted);
  await show(page, row, 1800);
  await concealed(page);
  await snap(page, label);
}

async function concealed(page) {
  assert.equal(await page.locator(".mail-channels").count(), 0);
  assert(!(await page.locator("body").innerText()).includes("@exchange.example.test"));
}

async function apply(page, state, snap) {
  const sheet = dialog(page, "发送介绍请求");
  await button(sheet, "查看我的画像").waitFor();
  const input = sheet.getByRole("textbox");
  await input.fill(note);
  await show(page, input, 1650);
  await snap(page, "note");
  await click(button(sheet, "检查留言并继续"));
  const send = button(sheet, "确认发送");
  await show(page, send, 1500);
  await snap(page, "confirm");
  assert(!state.application);
  const before = state.lookups.length;
  await click(send);
  const inbox = link(sheet, "查看收件箱");
  await show(page, inbox, 1250);
  assert(state.application && state.lookups.length > before);
  await click(inbox);
  await pending(page, state, snap, "sent");
}

async function connected(page, snap, role) {
  const other = role === "member" ? "peer" : "member";
  const exchange = mail(page).locator(".mail-channels");
  await exact(exchange, mailbox[other]).waitFor();
  await exact(mail(page), "已连接").waitFor();
  assert(!(await exchange.innerText()).includes(mailbox[role]));
  await show(page, exchange, 2050);
  await snap(page, "connected-" + role);
}

async function accept(page, state, snap) {
  await pending(page, state, snap, "received");
  await click(button(mail(page), "查看画像"));
  const panel = dialog(page, data.owner.display_name + "的画像");
  await panel.locator(".profile-document").waitFor();
  await pause(page, 1850);
  await snap(page, "requester");
  await click(button(panel, "同意并交换联系方式"));
  const confirm = button(panel, "确认同意并交换");
  await show(page, confirm, 1750);
  assert(!state.accepted);
  await concealed(page);
  await snap(page, "accept");
  await click(confirm);
  await connected(page, snap, "peer");
  assert(state.accepted);
}

async function exchange(page, peer, state, focus, snap) {
  await peer.goto(site + "/inbox?tab=incoming&grant_id=" + state.grant);
  await focus(peer);
  await accept(peer, state, snap);
  await focus(page);
  await click(button(page, "刷新收件箱"));
  await connected(page, snap, "member");
}

function writes(state) {
  const actions = state.calls
    .filter((row) => row.method !== "GET")
    .map(({ role, method, path }) => [role, method, path]);
  assert.deepEqual(actions, [
    ["member", "POST", "/me/profile/publish"],
    ["member", "POST", "/conversations/" + state.thread + "/turns"],
    ["member", "POST", "/contacts/requests"],
    ["peer", "PATCH", "/contacts/requests/" + state.grant],
  ]);
}

async function play({ state, open, record }) {
  const peer = await open("peer");
  const page = await open("member");
  await locked(page, state);
  const images = [];
  const snap = async (actor, name) => images.push(await shot(actor, folder, "meeting-" + name));
  const video = await record(page, async ({ focus }) => {
    await publish(page, state, snap);
    const paper = await discovery(page, state, snap);
    await recruit(page, state, snap);
    await ask(page, state, snap, paper);
    await apply(page, state, snap);
    await exchange(page, peer, state, focus, snap);
  });
  writes(state);
  return {
    video,
    images,
    memberPublished: state.published,
    teamGap: state.gap,
    exchanged: state.accepted,
  };
}

async function run(browser, fixtures) {
  const evidence = [];
  for (const viewport of sizes) {
    const state = await meetingState(data);
    const scope = { browser, fixtures, state, folder, viewport };
    const result = await film(scope, { name: "04-meeting", play });
    evidence.push(result);
    console.info(
      "画像发布、三处找人和双方同意交换核对通过",
      viewport.width,
      result.video.seconds,
      "秒",
    );
  }
  await writeFile(
    join(folder, "04-meeting-" + width + ".json"),
    JSON.stringify(evidence, null, 2) + "\n",
  );
}

const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
  args: ["--host-resolver-rules=MAP event.jiaoji.test ~NOTFOUND"],
});
try {
  const fixtures = await openFixtures(browser);
  try {
    await run(browser, fixtures);
  } finally {
    fixtures.close();
  }
} finally {
  await browser.close();
}
