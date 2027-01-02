// node --import tsx apps/app/test/pages/phase3/keyboard.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fixtureFor, openFixtures, origin } from "./backend.mjs";
import { checkLayout, ready, viewports, withReview } from "./capture.mjs";
import { eventFor } from "./events.mjs";

const sizes = [
  ...viewports,
  { width: 320, height: 640 },
  { width: 375, height: 667 },
  { width: 600, height: 800 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
];

function luminance(color) {
  assert.match(color, /^rgb\(\d+, \d+, \d+\)$/);
  const [r, g, b] = color.match(/\d+/g).map((raw) => {
    const value = Number(raw) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
}

// 仅抽查实色底的主按钮、步骤和正文。渐变海报及插图另看截图。
async function textOnSolid(element) {
  await element.waitFor();
  const sample = await element.evaluate((node) => {
    for (let parent = node; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      if (style.backgroundImage !== "none") break;
      if (style.backgroundColor.startsWith("rgb("))
        return [getComputedStyle(node).color, style.backgroundColor];
    }
  });
  assert(sample, "需要实色背景 " + element);
  const [light, dark] = sample.map(luminance).sort((a, b) => b - a);
  const ratio = (light + 0.05) / (dark + 0.05);
  assert(ratio >= 4.5, "文字对比度不足 " + element + " " + ratio);
  return ratio.toFixed(2);
}

const active = (locator) => locator.evaluate((item) => item === document.activeElement);

async function focused(locator) {
  await locator.waitFor({ state: "visible" });
  const box = await locator.evaluate(async (item) => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const { left, top, width, height } = item.getBoundingClientRect();
    const hit = document.elementFromPoint(left + width / 2, top + height / 2);
    return { focused: item === document.activeElement, free: item.contains(hit), top, height };
  });
  assert(box.focused && box.free, "焦点丢失或被遮挡 " + locator + " " + JSON.stringify(box));
}

async function tabTo(page, target) {
  await target.waitFor({ state: "visible" });
  for (let i = 0; i < 48; i++) {
    if (await active(target)) return focused(target);
    await page.keyboard.press("Tab");
  }
  throw Error("按 Tab 不能走到 " + target);
}

async function openDialog(page, trigger, dialog) {
  await tabTo(page, trigger);
  await page.keyboard.press("Enter");
  await dialog.waitFor();
  assert(await dialog.evaluate((panel) => panel.contains(document.activeElement)));
}

async function escape(page, dialog, trigger) {
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await focused(trigger);
}

async function home(page, test) {
  await page.goto(origin + test.event.route);
  const action = page.locator(".mh-action").first();
  await action.waitFor();
  await ready(page);
  await checkLayout(page);
  const primary = await textOnSolid(action);
  const step = await textOnSolid(page.locator(".mh-steps button").last());
  console.info("主按钮和步骤", primary, step);
  const poster = page.getByRole("button", { name: "完整海报", exact: true });
  const image = page.getByRole("dialog", { name: "活动海报" });
  await openDialog(page, poster, image);
  await image.locator("img").waitFor();
  await escape(page, image, poster);
  const stage = page.locator(".mh-phases button").nth(1);
  const timeline = page.locator("dialog.mh-phase-info");
  await openDialog(page, stage, timeline);
  await escape(page, timeline, stage);
  assert.equal(await stage.getAttribute("aria-current"), "step");
  const ice = page.getByRole("dialog", { name: "破冰问答" });
  await openDialog(page, action, ice);
  const more = ice.getByRole("button", { name: "换朋友回答" });
  await tabTo(page, more);
  for (const label of ["看看追问", "再来一题", "换朋友回答"]) {
    await page.keyboard.press("Enter");
    await focused(ice.getByRole("button", { name: label, exact: true }));
  }
  await escape(page, ice, action);
}

async function manual(page, test) {
  await page.goto(origin + "/p/" + test.profile.owner.handle);
  await page.getByRole("button", { name: "复制链接" }).waitFor();
  await ready(page);
  await checkLayout(page);
  const drawer = page.locator(".paper-contents");
  const mobile = await drawer.locator("summary").isVisible();
  if (mobile) {
    await tabTo(page, drawer.locator("summary"));
    await page.keyboard.press("Enter");
    await drawer.locator("nav").waitFor();
  }
  const list = mobile ? drawer : page.locator("#contents");
  const about = list.locator('a[href="#about"]');
  await tabTo(page, about);
  await page.keyboard.press("Enter");
  if (mobile) await drawer.locator("nav").waitFor({ state: "hidden" });
  const section = page.locator(".profile-document #about");
  await page.locator(".profile-document #about:focus").waitFor();
  const bio = section.locator("p").first();
  assert(
    await bio.evaluate((node) => parseFloat(getComputedStyle(node).fontSize) >= 16),
    "说明书正文字号",
  );
  console.info("说明书正文", await textOnSolid(bio));
  const title = section.locator("h2").first();
  await title.waitFor();
  const visible = await title.evaluate((node) => {
    const { left, top, width, height } = node.getBoundingClientRect();
    return node.contains(document.elementFromPoint(left + width / 2, top + height / 2));
  });
  assert(visible, "目录跳转后标题被遮挡");
}

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
try {
  const backend = await openFixtures(browser);
  try {
    for (const viewport of sizes) {
      for (const action of [home, manual]) {
        const test = fixtureFor(await eventFor(action === home ? 1 : 2, action === home), "rich");
        backend.use(test);
        await withReview(browser, viewport, test, action === home, (page) => action(page, test));
        console.info("键盘通过", viewport.width, action.name);
      }
    }
  } finally {
    backend.close();
  }
} finally {
  await browser.close();
}
