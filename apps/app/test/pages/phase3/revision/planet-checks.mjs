import assert from "node:assert/strict";
import { planetPath } from "@jiaoji/schema";
import { eventId } from "../../fixtures.mjs";
import { checkLayout, ready } from "../capture.mjs";
import { button, click, link, pause } from "../scenes/browser.mjs";
import { site } from "../scenes/stage.mjs";
import { dragAcross } from "./dual.mjs";

const sky = (page) => page.locator('.find-planet[data-ready="true"]');
const stars = (page) => sky(page).locator(".find-star");
const profile = (page) => page.getByRole("dialog", { name: "乔木的完整画像" });
const member = (page) => button(sky(page), "查看乔木的主页");
const refresh = (page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));
const atPlanet = (url) => url.origin === site && url.pathname === "/find";
const endpoint = site + "/api" + planetPath(eventId);

async function checkHeader(page, home) {
  const header = sky(page).locator(".find-toolbar");
  assert.equal(await header.locator("h1").innerText(), "活动助手");
  const direction = await header.locator(".find-direction").getAttribute("title");
  assert(direction.includes(home.poster.title));
  const phase = home.phases.find((row) => row.id === home.current_phase);
  if (phase && !home.phase_gap) assert(direction.includes(phase.label));
  const single = await header.evaluate((row) => {
    const bounds = row.getBoundingClientRect();
    const center = bounds.top + bounds.height / 2;
    return (
      bounds.height <= 64 &&
      [...row.children].every((child) => {
        const rect = child.getBoundingClientRect();
        if (!rect.width || !rect.height) return true;
        return (
          rect.top <= center &&
          rect.bottom >= center &&
          rect.left >= 0 &&
          rect.right <= innerWidth + 1
        );
      })
    );
  });
  assert(single, "星球顶部没有收在同一行");
  await checkLayout(page);
}

async function people(page, state) {
  await page.waitForURL(atPlanet);
  await member(page).waitFor();
  await ready(page);
  const expected = state.data.cards.map((row) => row.display_name);
  const shown = await stars(page).evaluateAll((nodes) =>
    nodes.map((node) => {
      const photo = node.querySelector("img");
      const name = node.querySelector("span")?.textContent;
      if (!(photo?.complete && photo.naturalWidth && photo.naturalHeight)) return null;
      if (node.disabled || node.getAttribute("aria-label") !== "查看" + name + "的主页")
        return null;
      return name;
    }),
  );
  assert(expected.length > 0 && expected.length <= 24);
  assert.deepEqual(shown, expected);
  assert.equal(await sky(page).locator(".ev-orb-dot").count(), 0);
  await checkHeader(page, state.event.home);
}

async function rotate(page) {
  const orb = sky(page).locator(".ev-orb");
  const { x, y, width, height } = await orb.boundingBox();
  const start = x + width * 0.72;
  const center = y + height / 2;
  const delta = -Math.min(195, width * 0.46);
  const positions = () =>
    stars(page).evaluateAll((nodes) =>
      nodes.map((node) => {
        const rect = node.getBoundingClientRect();
        return rect.x + rect.width / 2;
      }),
    );
  const before = await positions();
  if (page.viewportSize().width === 390) await dragAcross(page, start, center, delta);
  else {
    await page.mouse.move(start, center);
    await page.mouse.down();
    await page.mouse.move(start + delta, center, { steps: 14 });
    await page.mouse.up();
  }
  // 鼠标悬停时球停转，点选不依赖某一帧的坐标。
  await page.mouse.move(start + delta, center);
  await ready(page);
  const after = await positions();
  assert(
    before.some((x, i) => Math.abs(x - after[i]) > 24),
    "拖动未改变星球朝向",
  );
  assert.equal(await sky(page).locator("dialog[open]").count(), 0, "拖动误开了画像");
}

async function paper(page, state) {
  const drawer = profile(page);
  await drawer.locator(".profile-paper .profile-document").waitFor();
  await drawer.getByText("拐角导航", { exact: true }).first().waitFor();
  await button(drawer, "想认识").waitFor();
  const key = state.lookups.at(-1);
  assert.equal(state.planet.issued.get(key)?.item.id, state.data.cards[0].id);
  assert(state.planet.reviews.some((ids) => ids.length === 1 && ids[0] === key));
  const privateParts = drawer.locator('.mail-channels, .jj-friend-channels, img[alt*="二维码"]');
  assert.equal(await privateParts.count(), 0);
  return drawer;
}

// 录屏只走这段。调用时已有星球，退出仍停在原星球，不发消息或跳去另一个入口。
export async function visitPlanet(page, state, snap) {
  await people(page, state);
  const { batches } = state.planet;
  const count = state.lookups.length;
  await rotate(page);
  assert.equal(state.lookups.length, count);
  await pause(page, 300);
  await click(member(page));
  const drawer = await paper(page, state);
  await pause(page, 850);
  await snap?.("planet-profile");
  await click(button(drawer, "关闭"));
  await drawer.waitFor({ state: "hidden" });
  await member(page).waitFor();
  assert(await sky(page).getByLabel("输入框", { exact: true }).isEnabled());
  assert.equal(state.planet.batches, batches);
  assert(!state.thread && !state.application);
}

// 在浏览器逐帧记录实际可见的卡片和星球。跨整页重载会丢失记录，必须判为失败。
export async function startFrames(page) {
  await page.evaluate(() => {
    const stats = { blank: 0, loading: 0, exposure: 0, overlap: 0, frames: 0 };
    const visible = (element) =>
      element?.getClientRects().length &&
      element.checkVisibility({
        opacityProperty: true,
        visibilityProperty: true,
      });
    const observe = () => {
      const deck = visible(document.querySelector(".jd-cloud-button"));
      const planet = [...document.querySelectorAll(".find-planet")].find(visible);
      stats.frames++;
      if (!planet && !deck) stats.blank++;
      if (planet && deck) stats.overlap++;
      if (/正在核对本场权限|正在加载|加载中/u.test(document.body.innerText)) stats.loading++;
      if (planet?.querySelector(".find-star, .find-question :enabled, .find-prompts :enabled"))
        stats.exposure++;
      window.planetFrames = { stats, handle: requestAnimationFrame(observe) };
    };
    observe();
  });
}

export async function stopFrames(page, pending = true) {
  const stats = await page.evaluate(() => {
    const sample = window.planetFrames;
    if (!sample) return null;
    cancelAnimationFrame(sample.handle);
    delete window.planetFrames;
    return sample.stats;
  });
  assert(stats && stats.frames > 1, "星球转场未连续记录");
  assert(stats.overlap > 0, "切换时没有保留旧卡片");
  assert.equal(stats.blank, 0, "卡片和星球同时消失");
  assert.equal(stats.loading, 0, "转场出现加载提示");
  if (pending) assert.equal(stats.exposure, 0, "复核前展示姓名或允许发送");
  console.info(
    pending ? "慢速切换" : "长按进入",
    stats.frames,
    "帧，同时可见",
    stats.overlap,
    "空白",
    stats.blank,
    "加载提示",
    stats.loading,
  );
}

async function waiting(page, state, snap) {
  const pending = page.locator('.find-planet[data-ready="false"]:visible');
  await pending.locator(".ev-orb-core").waitFor();
  assert.equal(await pending.locator(".find-star, .ev-orb-dot").count(), 0);
  assert(await pending.getByLabel("输入框", { exact: true }).isDisabled());
  assert(await button(pending, "发送").isDisabled());
  assert.equal(await pending.locator(".find-prompts button:disabled").count(), 3);
  const text = await pending.textContent();
  for (const row of state.data.cards) assert(!text.includes(row.display_name));
  assert(!/正在核对|加载/u.test(text));
  assert(!state.thread);
  await snap?.("planet-pending");
}

async function slowEntry(page, state, snap) {
  const gate = Promise.withResolvers();
  const delay = async (route) => {
    await page.waitForTimeout(480);
    await route.fallback();
  };
  const hold = async (route) => {
    await gate.promise;
    await route.fallback();
  };
  await page.route(atPlanet, delay);
  await page.route(endpoint, hold);
  try {
    await startFrames(page);
    await Promise.all([
      page.waitForRequest(endpoint),
      page.waitForURL(atPlanet),
      click(button(page, "搜索想找的人")),
    ]);
    await pause(page, 360);
    await waiting(page, state, snap);
  } finally {
    try {
      await stopFrames(page);
    } finally {
      gate.resolve();
      await page.unroute(endpoint, hold);
      await page.unroute(atPlanet, delay);
    }
  }
}

async function revokeOne(page, state) {
  const person = state.data.cards[0];
  await member(page).press("Enter");
  await paper(page, state);
  const before = state.planet.reviews.length;
  state.planet.withdrawn.add(person.id);
  await refresh(page);
  await profile(page).waitFor({ state: "hidden" });
  await member(page).waitFor({ state: "detached" });
  await stars(page).first().waitFor();
  assert.equal(await stars(page).count(), state.data.cards.length - 1);
  assert(!(await sky(page).textContent()).includes(person.display_name));
  assert(state.planet.reviews.slice(before).some((ids) => ids.length === state.data.cards.length));
}

async function hideList(page, state, snap) {
  state.planet.visible = false;
  await refresh(page);
  await sky(page).getByText("主办方未向你开放本场名单", { exact: false }).waitFor();
  assert.equal(await sky(page).locator(".ev-orb-dot").count(), 24);
  assert.equal(await stars(page).count(), 0);
  const text = await sky(page).textContent();
  for (const row of state.data.cards) assert(!text.includes(row.display_name));
  await snap?.("planet-hidden");
}

async function shutEntry(page, state, snap) {
  const { home } = state.event;
  const assistants = home.assistants;
  const reads = state.planet.reviews.length;
  try {
    home.assistants = { ...assistants, people: false, activity: true };
    await refresh(page);
    const questions = page.getByRole("region", { name: "活动助手", exact: true });
    await questions.locator(".tp-say").filter({ hasText: home.poster.title }).waitFor();
    assert(await questions.getByLabel("输入框", { exact: true }).isEditable());
    assert.equal(await page.locator(".find-star, .find-planet").count(), 0);
    assert.equal(state.planet.reviews.length, reads);
    home.assistants = { ...assistants, people: false, activity: false };
    await refresh(page);
    await page.locator(".find-notice").filter({ hasText: "暂未开放活动助手" }).waitFor();
    assert.equal(await page.locator(".find-star, .find-question, .find-prompts").count(), 0);
    assert.equal(state.planet.reviews.length, reads);
    assert(!state.thread && !state.application);
    await snap?.("planet-closed");
  } finally {
    home.assistants = assistants;
  }
}

// 非录屏走查。两种视口从同场第一张刷卡开始，结束后恢复模拟权限和原入口。
export async function checkPlanet(page, state, snap) {
  assert(!state.skips.length && !state.thread);
  const { batches } = state.planet;
  try {
    await slowEntry(page, state, snap);
    await visitPlanet(page, state);
    await revokeOne(page, state);
    await hideList(page, state, snap);
    await shutEntry(page, state, snap);
    assert.equal(state.planet.batches, batches + 1, "复核时又申请了一批曝光");
  } finally {
    state.planet.withdrawn.clear();
    state.planet.visible = true;
  }
  await click(link(page, "回到刷卡片"));
  await button(page, "看乔木的完整画像").waitFor();
  await page.locator(".jd-cloud-button").waitFor();
}
