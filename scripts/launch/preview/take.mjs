// 只拍四个真实页面。复用八条线的本机登录与活动标识，不在页面上替换任何业务数据。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { configuration, insist, outputFile } from "../browser/settings.mjs";
import { roles } from "../browser/roles.mjs";
import { home, visit } from "../journeys/event/ui.mjs";
import { apply, characters, expressions, palettes, surfaces } from "./apply.mjs";

const rolesBySurface = { home: "maker", team: "later", contest: "judge", inbox: "maker" };
const ready = {
  home: ".mh-features .mh-find:has(> .mh-goal + .sky-cloud)",
  team: ".ac-cards .ac-card",
  contest: ".ac-member .ac-score",
  inbox: '.mail-list[aria-busy="false"] .mail-card',
};

function session(browser, config) {
  const state = JSON.parse(readFileSync(outputFile(config.folder, "state.json"), "utf8"));
  insist(state.hack?.home && state.organizing?.approved, "请先走完黑客松审核和入场");
  const record = () => insist(false, "请使用本次真实网页走查的现有角色");
  return roles(browser, { ...config, existingOnly: true }, { state, record }).c;
}

async function show(c, surface) {
  const role = rolesBySurface[surface];
  let page;
  if (surface === "home") page = await home(c, role);
  else if (surface === "inbox") page = await c.login(role, "/inbox?event_id=" + c.state.hack.id);
  else page = (await visit(c, role, surface)).page();
  await page.bringToFront();
  await waitForContent(page, surface);
  const route = new URL(page.url());
  if (surface === "inbox") {
    insist(
      route.pathname === "/inbox" && route.searchParams.get("event_id") === c.state.hack.id,
      "请核对收件箱场次",
    );
  } else {
    insist(route.pathname === c.state.hack.home, "请核对板块所在的活动");
  }
  const snapshot = await c.read(role, "/api/events/" + c.state.hack.id + "/home");
  insist(snapshot.event_id === c.state.hack.id, "请确认当前活动");
  return { page, template: snapshot.template_id, surface };
}

async function waitForContent(page, surface) {
  await page.locator(ready[surface]).first().waitFor();
  if (surface === "contest") await page.locator(".ac-files button").first().waitFor();
  if (surface !== "inbox") return;
  const first = page.locator(".mail-card").first();
  await first.locator(".mail-note").waitFor();
  await first
    .getByText(/正在核对申请和授权|正在核对本场卡片/)
    .first()
    .waitFor({ state: "hidden" });
}

async function settle(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.allSettled(Array.from(document.images, (img) => img.decode()));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

async function reset(page, surface) {
  // 重新打开相同网址，清除上一套评审样式和装饰，不改变活动阶段。
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForContent(page, surface);
}

async function focusOn(target) {
  await target.evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
}

async function picture(page, config, label, target) {
  await settle(page);
  const name = config.viewport.width + "-" + label + ".png";
  const path = outputFile(join(config.folder, "shots"), name);
  await (target ?? page).screenshot({ path, animations: "disabled" });
  console.info("已保存", name);
}

async function views(config, sample, palette) {
  const { page, surface } = sample;
  if (palette !== "now") {
    await reset(page, surface);
    await apply(page, { surface, template: sample.template, palette });
  }
  const name = surface + "-" + palette;
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  const main = page.locator(surface === "inbox" ? ".mail-hub" : "main.mh").first();
  await main.evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
  await picture(page, config, name);
  if (surface === "home" || surface === "contest") {
    await focusOn(page.locator(ready[surface]).first());
    await picture(page, config, name + "-detail");
  }
}

async function characterSet(config, sample) {
  const { page, template } = sample;
  for (const character of characters) {
    for (const expression of expressions) {
      await reset(page, "home");
      await apply(page, { surface: "home", template, palette: palettes[0], character, expression });
      const features = page.locator(".mh-features");
      await features.locator('[data-mascot="large"]').waitFor();
      await features.locator('[data-mascot="small"]').waitFor();
      await focusOn(features);
      const name = "assistant-" + character + "-" + expression;
      await picture(page, config, name);
      await picture(page, config, name + "-feature", features);
    }
  }
}

async function capture(browser, config, tasks) {
  const c = session(browser, config);
  for (const item of tasks) {
    const surface = item === "characters" ? "home" : item;
    const sample = await show(c, surface);
    if (item === "characters") await characterSet(config, sample);
    else for (const palette of ["now", ...palettes]) await views(config, sample, palette);
  }
}

async function main(tasks) {
  insist(
    tasks.length && tasks.every((item) => [...surfaces, "characters"].includes(item)),
    "请指定评审页",
  );
  const config = configuration(process.env);
  insist(!config.ai, "选样不调用模型");
  const browser = await chromium.launch({
    headless: true,
    executablePath: config.chrome,
    args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"],
  });
  try {
    await capture(browser, config, tasks);
  } finally {
    await browser.close();
  }
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  const location = error.stack?.match(/(?:take|apply|roles|ui|index)\.mjs:\d+:\d+/g);
  console.error("请核对当前场次、角色和板块是否已准备好", error.name, location?.slice(0, 4));
  process.exitCode = 1;
}
