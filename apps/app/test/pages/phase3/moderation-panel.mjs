// node --import tsx apps/app/test/pages/phase3/moderation-panel.mjs <仓库外目录> [390|1440|both]
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { openFixtures, origin } from "./backend.mjs";
import { outputFolder, reviewPage, shot, viewports } from "./capture.mjs";
import { managementRoute } from "./management-fixtures.mjs";
import { hostFlow, reporterFlow } from "./moderation-actions.mjs";
import { moderationCase, reply } from "./moderation-fixtures.mjs";

function photographer(page, images, folder) {
  return async (name, zone) => {
    await zone.waitFor();
    await zone.evaluate(async (node) => {
      await document.fonts.ready;
      if (node.tagName !== "DIALOG") node.scrollIntoView({ block: "center", behavior: "instant" });
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    });
    const problems = await zone.evaluate((node) => {
      const selectors = ".pz-mod-list li,.pz-mod-original,.pz-mod-confirm,.mh-news-item,button";
      const nodes = [node, ...node.querySelectorAll(selectors)];
      const issues = nodes.filter(
        (item) => item.clientWidth && item.scrollWidth > item.clientWidth + 1,
      );
      const box = node.getBoundingClientRect();
      if (box.bottom <= 0 || box.top >= innerHeight) issues.push(node);
      return issues.map((item) => item.className || item.tagName);
    });
    assert.deepEqual(problems, [], name + " 需要检查可见范围和内容宽度");
    images.push(await shot(page, folder, "moderation-" + name));
  };
}

export async function handleRoute(state, role, route) {
  const request = route.request();
  const url = new URL(request.url());
  assert.equal(url.origin, origin);
  const method = request.method();
  const body = url.pathname.endsWith("/decision") ? request.postDataJSON() : undefined;
  const response = reply(state, role, method, url.pathname + url.search, body);
  if (!response) {
    assert.equal(method, "GET", "未登记的写入请求");
    if (role === "member" && url.pathname === state.host.base) state.denials++;
    return managementRoute(state.host, route);
  }
  if (response.status >= 400) {
    if (role === "member") {
      const target = state.rows.find(
        (item) => url.pathname === state.host.base + "/content-reports/" + item.id,
      );
      assert(
        target && target.target_kind !== "post" && method === "GET" && response.status === 404,
      );
      state.probes.add(target.target_kind);
    }
    state.host.codes.push(response.status);
  }
  return route.fulfill(response);
}

function checkErrors(state, role, test, errors, start) {
  const expected = state.host.codes.slice(start);
  if (role === "member") {
    // 开发模式可能在第二次挂载时重读管理入口。另两次查找必须各自对应一条非帖子举报。
    assert(state.denials === 1 || state.denials === 2);
    assert.deepEqual([...state.probes].sort(), ["project", "team"]);
  }
  const ordered =
    role === "member" ? Array(2 + state.denials).fill(404) : state.reverse ? [503] : [503, 403];
  assert.deepEqual(expected, ordered, "只允许已登记的失败、跨服务查找和权限拒绝");
  for (const message of errors) {
    const match = message.match(/^控制台错误 Failed to load resource:.*\b(403|404|503)\b/);
    const index = match ? expected.indexOf(Number(match[1])) : -1;
    assert(index >= 0, message);
    expected.splice(index, 1);
  }
  assert.deepEqual(
    test.requests.filter((row) => row.status >= 400),
    [],
  );
  const resource = role === "member" ? state.host.base + "/home" : state.host.base;
  assert(
    test.requests.some((item) => item.signed && item.path === resource),
    "未读取对应角色的本场虚构数据",
  );
}

async function inspect(state, role, run) {
  const { browser, fixtures, viewport, folder, images } = run;
  const host = role === "host";
  const test = host ? state.host.test : state.participant;
  state.host.denied = !host;
  state.denials = 0;
  state.probes = new Set();
  fixtures.use(test);
  const { page, errors } = await reviewPage(browser, viewport, {
    signed: true,
    when: test.event.home.as_of,
  });
  const start = state.host.codes.length;
  const exceptions = [];
  try {
    await page.route(origin + "/api/**", async (route) => {
      try {
        await handleRoute(state, role, route);
      } catch (error) {
        exceptions.push(error);
        await route.abort();
      }
    });
    const flow = host ? hostFlow : reporterFlow;
    await flow({ page, state, picture: photographer(page, images, folder) });
    if (exceptions.length) throw exceptions[0];
    checkErrors(state, role, test, errors, start);
  } catch (error) {
    console.error("举报处置检查失败", role, viewport.width, errors);
    throw exceptions[0] ?? error;
  } finally {
    await page.close();
  }
}

export async function reviewModeration(browser, fixtures, viewport, folder) {
  const images = [];
  const scenarios = [];
  const run = { browser, fixtures, viewport, folder, images };
  for (const reverse of [false, true]) {
    const state = await moderationCase(reverse);
    await inspect(state, "host", run);
    if (!reverse) await inspect(state, "member", run);
    assert.deepEqual(state.host.writes, []);
    scenarios.push({
      decisions: state.saved,
      submissions: state.writes.length,
      readByReporter: state.notices.filter((notice) => notice.item.read_at).length,
      expectedResponses: state.host.codes,
    });
  }
  assert.equal(new Set(images).size, images.length);
  return {
    source:
      "真实主办台和活动页面，虚构人物和模拟接口。处理结果与通知在本机示例中联动，未连接实际投递服务。",
    viewport,
    scenarios,
    images,
  };
}

async function main() {
  const [directory, width = "both"] = process.argv.slice(2);
  assert(["390", "1440", "both"].includes(width));
  const folder = await outputFolder(directory);
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
  try {
    const fixtures = await openFixtures(browser);
    try {
      for (const viewport of viewports) {
        if (width !== "both" && String(viewport.width) !== width) continue;
        const result = await reviewModeration(browser, fixtures, viewport, folder);
        await writeFile(
          join(folder, "moderation-" + viewport.width + ".json"),
          JSON.stringify(result, null, 2) + "\n",
        );
        console.info("举报处置", viewport.width, result.images.length);
      }
    } finally {
      fixtures.close();
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
