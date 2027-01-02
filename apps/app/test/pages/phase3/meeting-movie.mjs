// node --import tsx apps/app/test/pages/phase3/meeting-movie.mjs <仓库外目录> <仓库外证据目录> [390|1440|both]
// 两个独立浏览器会话使用同一批虚构人物。真实答复只从已核对的记录中读取。
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { applicationTopicsPath, matchCardText } from "@jiaoji/schema";
import { chromium } from "playwright";
import { eventId } from "../fixtures.mjs";
import { openFixtures } from "./backend.mjs";
import { outputFolder, ready, shot, viewports } from "./capture.mjs";
import { cardReason } from "./discover-controls.mjs";
import { button, click, film, link, pause, show } from "./scenes/browser.mjs";
import { site } from "./scenes/stage.mjs";
import { assertDisplayable, readEvidence } from "./meeting-evidence.mjs";
import { meetingState } from "./meeting-data.mjs";
import { checkMasked, expectedFailure } from "./meeting-contacts.mjs";
import { apply, exchange, protectRecording } from "./meeting-mail.mjs";
import { previewPanel, stageOf } from "./wizard.mjs";

const [directory, input, width = "both"] = process.argv.slice(2);
const sizes = viewports.filter((view) => width === "both" || String(view.width) === width);
assert(sizes.length, "屏宽请选择 390、1440 或 both。");
const data = await readEvidence(input);
const folder = await outputFolder(directory);
const discover = site + "/discover?event=" + eventId + "&via=discover";
const exact = (scope, text) => scope.getByText(text, { exact: true });
const dialog = (page, name) => page.getByRole("dialog", { name, exact: true });
const card = (page) => button(page, "看" + data.peer.name + "的完整画像");

async function locked(page, state) {
  await page.goto(site + state.event.route);
  await exact(page.locator(".mh-features .mh-profile + .mh-find"), "活动助手").waitFor();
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
  const review = stageOf(page, "review");
  await review.getByRole("heading", { name: "先核对一遍内容" }).waitFor();
  await pause(page, 1900);
  await snap(page, "review");
  await show(page, button(review, "都对，看看效果"), 1150);
  const panel = await previewPanel(page);
  const preview = panel.getByRole("article", { name: "简卡预览", exact: true });
  await preview.waitFor();
  assert(state.previewed && (await preview.innerText()).includes(data.owner.display_name));
  await show(page, preview);
  await snap(page, "brief");
  const listed = panel.getByRole("checkbox", { name: /允许同场的人用 AI/ });
  await listed.waitFor();
  assert(await listed.isChecked());
  const share = panel.getByRole("checkbox", { name: /本次发布允许未登录访客打开主页/ });
  await show(page, share, 1000);
  assert(!(await share.isChecked()));
  await share.check();
  assert(await share.isChecked());
  const submit = button(panel, "确认并发布");
  await show(page, submit, 1750);
  await snap(page, "publication");
  await click(submit);
  await page.waitForURL(discover);
  await card(page).waitFor();
  assert(state.published);
  const start = button(page, "开始看");
  await start.waitFor();
  await pause(page);
  await snap(page, "instructions");
  await click(start);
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
  const panel = dialog(page, data.peer.name + "的完整画像");
  const paper = panel.locator(".profile-document");
  await paper.waitFor();
  assert(state.lookups.slice(before).includes(id));
  const text = await paper.innerText();
  checkPaper(text);
  await checkMasked(panel);
  await button(panel, "想认识").waitFor();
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

// 仅旧录屏沿用 50 字容量。先根据证据判断应展示的内容，不能从画面倒推是否允许省略。
const recordedLimit = 50;
function recordedReason(value) {
  const full = matchCardText(value);
  if ([...full].length <= recordedLimit) return full;
  const first = full.match(/^[^。！？!?]+[。！？!?]+[”’」』）】"]*/u)?.[0];
  if (!first || [...first].length > recordedLimit) return "";
  for (const [open, close] of ["“”", "「」", "『』", "（）"]) {
    if (first.includes(open) !== first.includes(close)) return "";
  }
  return first;
}

async function recordedCard(page, match) {
  const row = card(page);
  const highlights = row.locator(".sheet-highlights");
  const story = highlights.locator(".timeline-copy h3:visible");
  await story.waitFor();
  const history =
    match.card.timeline?.find((item) => [...item.title].length <= 32)?.title ??
    match.card.work.find((item) => [...item].length <= 42);
  assert.equal(await story.innerText(), history);
  assert((await highlights.locator('[id$="-offers"],[id$="-strengths"]').count()) > 0);
  assert.equal(await highlights.locator('[id$="-needs"]').count(), 0);
  assert(!(await highlights.textContent()).includes(data.need.rank[0].text));
  const reason = recordedReason(match.reason);
  const quote = row.locator(".jd-reason");
  if (!reason) {
    assert.equal(await quote.count(), 0, "旧理由不可完整引用时应整段隐藏");
    return row.locator(".person-sheet");
  }
  await cardReason(row, "为什么是 TA", reason, recordedLimit);
  return quote;
}

async function discovery(page, state, snap) {
  const match = state.data.feed.items.find((item) => item.kind === "person").person;
  const row = card(page);
  const zone = await recordedCard(page, match);
  await show(page, row, 2050);
  await snap(page, "discovery");
  const paper = await openPerson(page, state, zone, match.recommendation_id);
  await pause(page, 1800);
  await snap(page, "profile-card");
  await turnPage(page, paper.panel, snap);
  await click(button(paper.panel, "关闭"));
  await paper.panel.waitFor({ state: "hidden" });
  const avatar = row.locator(".jd-photo");
  await avatar.locator("img").waitFor();
  await show(page, avatar, 1000);
  const again = await openPerson(page, state, avatar, match.recommendation_id);
  assert(again.text === paper.text, "头像和卡片应打开相同的完整主页");
  await pause(page, 1450);
  await snap(page, "profile-avatar");
  await click(button(again.panel, "关闭"));
  await again.panel.waitFor({ state: "hidden" });
  return paper.text;
}

async function settings(page) {
  await click(button(page, "筛选、设置和想认识我的人"));
  const drawer = dialog(page, "筛选和设置");
  const consent = button(drawer, "允许推荐我");
  await consent.waitFor();
  assert.equal(await consent.getAttribute("aria-pressed"), "true");
  return drawer;
}

async function recruit(page, state, snap) {
  const teams = link(await settings(page), "队伍找人");
  await show(page, teams, 950);
  await click(teams);
  await page.locator(".jd-top p").filter({ hasText: "从队伍找人" }).waitFor();
  const drawer = await settings(page);
  const select = drawer.getByLabel("选择队伍缺口");
  await show(page, select, 1400);
  assert.equal(await select.locator('option[value="0"]').innerText(), data.group.gaps[0]);
  await select.selectOption("0");
  await show(page, select, 1250, "start");
  await snap(page, "team");
  assert(!state.gap);
  await Promise.all([
    page.waitForResponse((res) => new URL(res.url()).search === "?gap=0"),
    click(button(drawer, "好了")),
  ]);
  await page.waitForURL((url) => url.searchParams.get("gap") === "0");
  const params = new URL(page.url()).searchParams;
  assert.equal(params.get("activity"), data.group.activity_id);
  assert.equal(params.get("team"), data.group.target_id);
  assert(state.gap);
  const person = state.data.team.items.find((row) => row.kind === "person").person;
  await recordedCard(page, person);
  await show(page, card(page), 1450);
  await snap(page, "team-result");
  const talk = button(page, "搜索想找的人");
  await show(page, talk, 950);
  const back = page.url();
  await click(talk);
  await page.waitForURL(
    (url) => url.pathname === "/find" && url.searchParams.get("event") === eventId,
  );
  await page.waitForFunction((href) => document.querySelector("a.find-back")?.href === href, back);
}

async function conversationCard(thread, peer) {
  const label = "第 1 位 " + peer.name;
  const person = thread.getByRole("article", { name: label, exact: true });
  const open = button(person, "看" + label + "的详情");
  const slip = open.locator(".person-slip");
  await slip.locator(".portrait").waitFor();
  assert.equal(await slip.locator(".slip-copy b").textContent(), peer.name);
  assert((await slip.locator(".slip-tags > span").count()) <= 3);
  const { width, height } = await slip.boundingBox();
  assert(Math.abs(width - (height * 16) / 9) < 2);
  assert.equal(await person.locator("a,button").count(), 1);
  // 这一轮已经核对了助手正文，卡内和卡外都不应重复一段理由。
  assert.equal(await thread.locator(".pp-reason").count(), 0);
  assert(!(await person.textContent()).includes(peer.reason));
  return { person, open };
}

async function ask(page, state, snap, paper) {
  const { chat, peer } = data;
  const planet = page.getByRole("region", { name: "星球找人", exact: true });
  await page.locator('.find-planet[data-ready="true"]').waitFor();
  assert.equal(await planet.locator(".find-star").count(), 0);
  assert.equal(await planet.locator(".ev-orb-dot").count(), 24);
  const greeting = await planet.locator(".find-hello .tp-say").innerText();
  assert(!state.thread && greeting.includes("活动助手"));
  await pause(page);
  await snap(page, "planet");
  const input = planet.getByLabel("输入框", { exact: true });
  await input.fill(chat.query);
  await button(planet, "放大星球").waitFor();
  await pause(page, 1700);
  await snap(page, "question");
  await click(button(planet, "发送"));
  const thread = page.locator('.find-stage[data-mode="chat"]');
  await exact(thread, greeting).waitFor();
  const answer = exact(page, chat.reply);
  await answer.waitFor();
  await exact(page, chat.choice.args.question).waitFor();
  assert(state.thread);
  await show(page, answer, 2250);
  await snap(page, "reply");
  const { person, open } = await conversationCard(thread, peer);
  await show(page, person, 1800);
  await snap(page, "conversation");
  const opened = await openPerson(page, state, open, peer.recommendation_id);
  assert(opened.text === paper, "对话与发现页应打开相同的发布版");
  await pause(page, 1450);
  await snap(page, "profile-conversation");
  await click(button(opened.panel, "想认识"));
}

function writes(state) {
  const actions = state.calls
    .filter((row) => row.method !== "GET")
    .map(({ role, method, path }) => [role, method, path]);
  assert.deepEqual(actions, [
    ["member", "POST", "/me/profile/publish"],
    ["member", "POST", "/conversations/" + state.thread + "/turns"],
    ["member", "POST", applicationTopicsPath],
    ["member", "POST", "/contacts/requests"],
    ["peer", "PATCH", "/contacts/requests/" + state.grant],
    ["member", "PUT", "/match/events/" + eventId + "/meetings/" + state.grant],
  ]);
}

async function checkFrame(page) {
  const text = await page.locator("body").innerText();
  const values = await page
    .locator("textarea:visible,input:visible")
    .evaluateAll((fields) => fields.map((field) => field.value));
  assertDisplayable([text, ...values]);
  assert.equal(
    await page
      .locator(
        '.jj-friend-channels:visible, .contact-links:visible, .profile-document #contact:visible, .qr-list:visible, img[alt*="二维码"]:visible',
      )
      .count(),
    0,
  );
}

async function play({ state, open, record }) {
  const peer = await open("peer");
  const page = await open("member");
  await Promise.all([protectRecording(page), protectRecording(peer)]);
  const actor = state.actors.find((row) => row.page === page);
  expectedFailure(actor, site + "/api" + applicationTopicsPath, 409);
  await locked(page, state);
  const images = [];
  const snap = async (actor, name) => {
    await checkFrame(actor);
    images.push(await shot(actor, folder, "meeting-" + name));
  };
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
    feedback: state.feedback === "helpful",
    previewed: state.previewed,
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
      "画像发布、三处找人、一次同意成为好友和见面反馈核对通过",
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
