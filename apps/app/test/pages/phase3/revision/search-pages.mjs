import assert from "node:assert/strict";
import { eventId } from "../../fixtures.mjs";
import { ready, shot } from "../capture.mjs";
import { button, click, link, pause, show } from "../scenes/browser.mjs";
import { site } from "../scenes/stage.mjs";
import { visitPlanet, startFrames, stopFrames } from "./planet-checks.mjs";
import { dragAcross, swipe } from "./dual.mjs";

const exact = (scope, value) => scope.getByText(value, { exact: true });
const short = (ms) => new Promise((done) => setTimeout(done, ms));
const deck = site + "/discover?event=" + eventId + "&via=discover";
const first = (page) => button(page, "看乔木的完整画像");
const cloud = (page) => page.locator(".jd-cloud-button");
const field = (page) => page.getByLabel("问问云朵", { exact: true });
const orbit = (page) => page.getByRole("region", { name: "星球找人" });

export function photos(page, folder) {
  return async (name) => {
    const body = await page.locator("body").innerText();
    assert(!/https?:\/\/|localhost|127\.0\.0\.1|@|\d{8}/iu.test(body));
    assert(
      !(await page.locator('.mail-channels, .jj-friend-channels, img[alt*="二维码"]').count()),
    );
    await shot(page, folder, "find-" + name);
  };
}

async function back(page) {
  await click(link(page, "回到刷卡片"));
  await first(page).waitFor();
  await cloud(page).waitFor();
}

export async function openCards(page, state, snap) {
  await page.goto(site + state.event.route);
  await page.locator(".mh-features").waitFor();
  await page.locator(".mh-profile + .mh-find").getByText("活动助手", { exact: true }).waitFor();
  await click(button(page.getByRole("navigation", { name: "主导航" }), "找人"));
  await page.waitForURL(deck);
  await button(page, "开始看").waitFor();
  await snap("start");
  await click(button(page, "开始看"));
  await first(page).waitFor();
  await snap("deck");
  await click(button(page, "筛选、设置和想认识我的人"));
  const drawer = page.getByRole("dialog", { name: "筛选和设置" });
  await button(drawer, "允许推荐我").waitFor();
  await snap("drawer");
  for (const name of ["兴趣相同", "已签到", "还没组队"]) await click(button(drawer, name));
  await snap("conditions");
  await click(button(drawer, "关闭"));
  await drawer.waitFor({ state: "hidden" });
  assert.equal(state.cloud, 0);
  assert(!state.thread);
}

export async function askCloud(page, data, snap) {
  await click(cloud(page));
  await button(page, "能帮我什么").waitFor();
  await snap("examples");
  await field(page).fill(data.ask.prompt);
  await field(page).press("Enter");
  const bubble = page.locator(".jd-cloud-text");
  await bubble.waitFor();
  assert.equal(await bubble.innerText(), data.ask.answer.answer.replace(/^第1位/u, "TA "));
  assert((await page.locator(".jd-cloud-source").innerText()).includes("乔木"));
  await snap("cloud");
  await click(button(page, "知道了"));
}

async function skipThree(page, state, snap) {
  const cards = state.data.cards;
  for (let i = 0; i < 5; i++) {
    await button(page, "看" + cards[i].display_name + "的完整画像").waitFor();
    await swipe(page, -1);
    if (i === 2) {
      await button(page, "去星球找").waitFor();
      const image = cards[i + 1].card?.avatar?.src;
      if (image)
        await page
          .locator('.jd-summary:visible .jd-photo img[src="' + image + '"]')
          .first()
          .evaluate((node) => node.decode());
      await snap("three-skips");
      await click(button(page, "再刷刷"));
    } else {
      await short(250);
      assert(!(await button(page, "去星球找").count()));
    }
  }
  await exact(page, "这一批看完了").waitFor();
  await snap("empty");
  await click(button(page, "去星球找人"));
  await orbit(page).waitFor();
  assert(!state.thread);
  await back(page);
}

async function returnWithBrowser(page, state) {
  await click(button(page, "搜索想找的人"));
  await page.locator('.find-planet[data-ready="true"]:visible').waitFor();
  const count = state.planet.batches;
  await page.goBack();
  await first(page).waitFor();
  await cloud(page).waitFor();
  await page.locator(".jd-yes:enabled:visible").waitFor();
  await pause(page, 520);
  assert.equal(new URL(page.url()).pathname, "/discover");
  assert.equal(await page.locator(".find-transition").count(), 0);
  assert(!(await first(page).evaluate((node) => !!node.closest("[inert]"))));
  assert.equal(state.planet.batches, count, "后退时重复进入星球");
}

export async function hints(page, state, snap) {
  await returnWithBrowser(page, state);
  await skipThree(page, state, snap);
  assert.deepEqual([...state.skips].sort(), state.data.cards.map((p) => p.id).sort());
  await directQuestion(page, state.data.chat);
  await readFromStart(page, state.data.chat.query);
  await snap("direct");
  if (page.viewportSize().width === 390) await dragBrief(page);
  assert(state.thread && state.cloud === 1);
}

async function directQuestion(page, chat) {
  const release = Promise.withResolvers();
  let sends = 0;
  await page.route("**/turns", async (route) => {
    sends++;
    await release.promise;
    await route.fallback();
  });
  const thread = page.locator('.find-stage[data-mode="chat"]');
  const question = exact(thread, chat.query);
  let pending;
  try {
    await field(page).fill(chat.query);
    await field(page).press("Enter");
    await exact(thread, "正在核对本场信息…").waitFor();
    pending = await question.elementHandle();
    assert(!decodeURIComponent(page.url()).includes("定位漂移"));
  } finally {
    release.resolve();
  }
  await exact(thread, chat.reply).waitFor();
  assert.equal(sends, 1);
  assert.equal(await question.count(), 1);
  assert(await question.evaluate((node, before) => node === before, pending));
  await pending.dispose();
  await thread
    .getByRole("status")
    .filter({ hasText: "正在核对本场信息" })
    .waitFor({ state: "detached", timeout: 2000 });
}

async function readFromStart(page, query) {
  const scroller = page.locator(".tp-scroll");
  await pause(page, 1450);
  assert.equal(await scroller.evaluate((node) => node.scrollTop), 0);
  const welcome = scroller.locator(".tp-msg").first();
  assert((await welcome.innerText()).includes("我是活动助手"));
  for (const node of [
    welcome,
    exact(scroller, query),
    scroller.locator(".pp-open-profile").first(),
  ]) {
    const inside = await node.evaluate((el) => {
      const view = el.closest(".tp-scroll").getBoundingClientRect();
      const box = el.getBoundingClientRect();
      return box.top >= view.top && box.bottom <= view.bottom;
    });
    assert(inside);
  }
}

async function dragBrief(page) {
  const track = page.locator(".pp-track");
  await track.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  const { x, y, width, height } = await track.boundingBox();
  const center = Math.max(115, Math.min(page.viewportSize().height - 175, y + height / 2));
  await dragAcross(page, x + width * 0.8, center, -width * 0.66);
  await page.waitForFunction(() => document.querySelector(".pp-track").scrollLeft > 40);
  await track.press("ArrowLeft");
  await page.waitForFunction(() => document.querySelector(".pp-track").scrollLeft < 2);
}

async function hold(page) {
  const target = cloud(page);
  const area = await target.boundingBox();
  const x = area.x + area.width / 2;
  const y = area.y + area.height / 2;
  const touch = page.viewportSize().width === 390 && (await page.context().newCDPSession(page));
  try {
    if (touch) {
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    } else {
      await page.mouse.move(x, y);
      await page.mouse.down();
    }
    await target.locator("circle[data-holding=true]").waitFor();
    await page.waitForTimeout(280);
    assert(await first(page).isVisible());
    await page.waitForTimeout(470);
    if (touch) await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    else await page.mouse.up();
  } finally {
    if (touch) await touch.detach();
  }
  await orbit(page).waitFor();
}

export async function compact(page, snap, state) {
  await startFrames(page);
  await hold(page);
  await page.locator('.find-planet[data-ready="true"]').waitFor();
  await stopFrames(page, false);
  const planet = orbit(page);
  const hello = await planet.locator(".find-hello .tp-say").innerText();
  assert(hello.includes("我是活动助手") && hello.includes("想认识什么样的人"));
  await pause(page, 2000);
  await snap("planet");
  if (state) await visitPlanet(page, state, snap);
  const input = planet.getByLabel("输入框", { exact: true });
  await click(input);
  const expand = button(planet, "放大星球");
  await expand.waitFor();
  await pause(page, 1300);
  await snap("small");
  await click(expand);
  await page.locator('.find-planet[data-compact="false"]').waitFor();
  await pause(page, 1300);
  return { input, hello };
}

async function slideBrief(page, snap) {
  const track = page.locator(".pp-track");
  await show(page, track, 1750);
  await snap("brief");
  const hidden = await track.evaluate((node) => node.scrollWidth > node.clientWidth + 1);
  if (page.viewportSize().width === 390) assert(hidden);
  if (!hidden) {
    const firstCard = track.locator("article").first();
    const next = track.locator(".pp-open-profile").nth(1);
    await firstCard.locator("button").last().focus();
    await page.keyboard.press("Tab");
    assert(await next.evaluate((node) => node === document.activeElement));
    await snap("second-brief");
    return;
  }
  await click(button(page, "下一位"));
  await page.waitForFunction(() => document.querySelector(".pp-track").scrollLeft > 20);
  await pause(page, 1650);
  await snap("second-brief");
  await track.press("ArrowLeft");
  await page.waitForFunction(() => document.querySelector(".pp-track").scrollLeft < 2);
  await pause(page, 850);
}

async function checkReason(page, thread, chat) {
  const reply = exact(thread, chat.reply);
  const card = thread.locator(".pp-open-profile").first();
  const [view, tile, text] = await Promise.all([
    thread.locator(".tp-scroll").boundingBox(),
    card.boundingBox(),
    reply.boundingBox(),
  ]);
  assert(tile && view && text);
  for (const item of [reply, card]) {
    assert(
      await item.evaluate(
        (node) =>
          node.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
          Number(getComputedStyle(node.closest(".tp-msg")).opacity) > 0.97,
      ),
      "回复或简卡仍然透明",
    );
  }
  assert.equal(await thread.locator(".pp-strip .pp-reason").count(), 0, "对话不重复列理由");
  for (const box of [tile, text]) {
    assert(
      box.x >= view.x - 1 && box.x + box.width <= view.x + view.width + 1,
      "简卡或理由横向越界",
    );
    assert(
      box.y >= view.y - 1 && box.y + box.height <= view.y + view.height + 1,
      "首屏没能同时读完简卡和回复",
    );
  }
  console.info("简卡与理由同屏", page.viewportSize().width, {
    card: [tile.width, tile.height],
    replyBottom: text.y + text.height,
    viewBottom: view.y + view.height,
  });
}

export async function conversation(page, state, snap) {
  await pause(page, 1450);
  const { input, hello } = await compact(page, snap, state);
  assert(!state.thread);
  const chat = state.data.chat;
  await input.pressSequentially(chat.query, { delay: 52 });
  await pause(page, 1200);
  await click(button(orbit(page), "发送"));
  const thread = page.locator('.find-stage[data-mode="chat"]');
  await exact(thread, hello).waitFor();
  await exact(thread, chat.reply).waitFor();
  await exact(thread, chat.choice.args.question).waitFor();
  assert(state.thread);
  await readFromStart(page, chat.query);
  await checkReason(page, thread, chat);
  await snap("first-answer");
  await show(page, exact(thread, chat.reply), 1550);
  await snap("search");
  const briefs = page.locator(".pp-track article");
  assert.equal(await briefs.count(), 2);
  for (const [index, person] of chat.actions[0].args.people.entries()) {
    const row = briefs.nth(index);
    assert((await row.innerText()).includes(person.name));
    assert.equal(await row.locator(".pp-reason,.pp-note-label,.pp-small").count(), 0);
    assert.equal(await row.getByRole("button").count(), 1);
    assert(!(await row.innerText()).includes("想认识"));
    const box = await row.locator(".pp-open-profile").boundingBox();
    assert(box && Math.abs((box.width * 9) / 16 - box.height) < 0.1, "简卡必须整张 16:9");
  }
  await slideBrief(page, snap);
  await click(briefs.first().locator(".pp-open-profile"));
  const paper = page.getByRole("dialog", { name: "乔木的完整画像" });
  await paper.getByText("拐角导航", { exact: true }).first().waitFor();
  await button(paper, "想认识").waitFor();
  assert.equal(state.lookups.at(-1), chat.actions[0].args.people[0].recommendation_id);
  await ready(page);
  await pause(page, 1600);
  await snap("full");
}
