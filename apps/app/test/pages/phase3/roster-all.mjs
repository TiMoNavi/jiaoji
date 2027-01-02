// 真实主办页和邀请页，运行前需启动本机页面。名单和账号均为虚构。
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { openFixtures, origin } from "./backend.mjs";
import { outputFolder, reviewPage, shot, viewports } from "./capture.mjs";
import {
  directEntry,
  importList,
  manualReview,
  restore,
  restricted,
  roles,
} from "./roster-actions.mjs";
import { asAdministrator, rosterCase, rosterResponse } from "./roster-data.mjs";

function camera({ folder, images }, page) {
  return async (name, scope, block = "start") => {
    await scope.waitFor();
    const overflow = await scope.evaluate((node, position) => {
      node.scrollIntoView({ block: position, behavior: "instant" });
      const panel = node.closest("#event-members,#event-roster,dialog") ?? node;
      return panel.scrollWidth - panel.clientWidth;
    }, block);
    assert(overflow <= 1, name + " 内容横向溢出");
    images.push(await shot(page, folder, "roster-" + name));
  };
}

function respond(state, actor, route) {
  const request = route.request();
  const body = request.postData() ? request.postDataJSON() : undefined;
  const data = rosterResponse(state, actor, request.method(), new URL(request.url()), body);
  return data ? route.fulfill(data) : route.fallback();
}

async function visit(context, actor, run) {
  const { browser, viewport, state } = context;
  const { page, errors } = await reviewPage(browser, viewport, {
    signed: true,
    when: state.test.event.home.as_of,
  });
  const failures = [];
  try {
    await page.route(origin + "/api/**", async (route) => {
      try {
        await respond(state, actor, route);
      } catch (error) {
        failures.push(error);
        await route.abort();
      }
    });
    await run({ page, state, actor, picture: camera(context, page) });
    assert.deepEqual(errors, []);
    if (failures.length) throw failures[0];
  } catch (error) {
    throw failures[0] ?? error;
  } finally {
    await page.close();
  }
}

export function checkRoster(state) {
  assert.deepEqual(state.log, [
    "预览",
    "导入",
    "申请",
    "确认",
    "查进度",
    "直接入场",
    "申请",
    "拒绝",
    "确认",
    "查进度",
    "管理员",
    "工作人员",
    "评委",
    "嘉宾",
    "导出",
    "移出",
    "放回",
  ]);
  assert.equal(state.overview.claimed, 2);
  assert.equal(state.overview.awaiting, 0);
  assert.deepEqual(
    state.people.map((person) => person.duties),
    [["admin"], [], ["judge"], ["guest"], []],
  );
  assert.equal(state.event.member_count, 5);
  assert.deepEqual(
    state.test.requests.filter((row) => row.status >= 400),
    [],
  );
}

export async function reviewRoster(browser, fixtures, viewport, folder) {
  const state = await rosterCase();
  fixtures.use(state.test);
  const images = [];
  const context = { browser, viewport, state, images, folder };
  await visit(context, "owner", async (owner) => {
    await importList(owner);
    await visit(context, "prefill", (applicant) => manualReview(owner, applicant));
    await directEntry(owner);
    await visit(context, "direct", (applicant) => manualReview(owner, applicant));
    await roles(owner);
    await restore(owner);
  });
  asAdministrator(state);
  await visit(context, "admin", restricted);
  checkRoster(state);
  assert.equal(images.length, 23);
  assert.equal(new Set(images).size, images.length);
  assert(state.test.requests.some((row) => row.signed && row.path === state.invite));
  return {
    source: "本机产品页面，模拟学院名单、账号、导出与复核，无真实凭据或外部服务",
    viewport,
    images,
    actions: state.log,
  };
}

async function run() {
  const [directory, width = "both"] = process.argv.slice(2);
  assert(["390", "1440", "both"].includes(width));
  const folder = await outputFolder(directory);
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
  try {
    const fixtures = await openFixtures(browser);
    try {
      for (const viewport of viewports) {
        if (width !== "both" && String(viewport.width) !== width) continue;
        const result = await reviewRoster(browser, fixtures, viewport, folder);
        await writeFile(
          join(folder, "roster-" + viewport.width + ".json"),
          JSON.stringify(result, null, 2) + "\n",
        );
        console.info("学院名单、核验与分工", viewport.width, result.images.length);
      }
    } finally {
      fixtures.close();
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run();
