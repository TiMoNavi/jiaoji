// node --import tsx apps/app/test/pages/phase3/home-actions.mjs <仓库外目录>
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { examples } from "../fixtures.mjs";
import { fixtureFor, openFixtures, origin } from "./backend.mjs";
import { outputFolder, shot, viewports, withReview } from "./capture.mjs";
import { eventFor } from "./events.mjs";

const folder = await outputFolder(process.argv[2]);
const button = (page, name) => page.getByRole("button", { name, exact: true });
const back = (page) => button(page, "活动主页").click();

async function hero(page, event) {
  await page.goto(origin + event.route);
  await button(page, "完整海报").click();
  const poster = page.getByRole("dialog", { name: "活动海报" });
  const image = poster.locator("img");
  await image.waitFor();
  assert.deepEqual(
    await image.evaluate((img) => [img.naturalWidth, img.naturalHeight]),
    [1080, 1920],
  );
  await shot(page, folder, "home-poster");
  await button(poster, "关闭").click();

  const phases = page.locator(".mh-phases button");
  for (const [index, phase] of event.home.phases.entries()) {
    await phases.nth(index).press("Enter");
    const info = page.getByRole("dialog", { name: new RegExp(phase.label) });
    await info.waitFor();
    if (index === 1) await shot(page, folder, "home-phase");
    await page.keyboard.press("Escape");
    await info.waitFor({ state: "hidden" });
    assert.equal(await page.locator(".mh-phases [aria-current=step]").innerText(), "组队");
  }
  await page.getByRole("link", { name: "活动详情" }).click();
  await page.locator(".mh-details").waitFor();
  await shot(page, folder, "home-intro");
  await back(page);
}

async function registration(page, test) {
  const { home } = test.event;
  const path = "/api/events/" + home.event_id + "/roster/form/mine";
  test.member[path] = { enabled: false };
  assert.equal(await button(page, "活动问答").count(), 0);
  await page.locator(".mh-profile + .mh-find").getByText("活动助手", { exact: true }).waitFor();
  await button(page, "我的报名").click();
  await page.getByText("本场没有开放报名题。").waitFor();
  assert.equal(new URL(page.url()).hash, "#registration");
  await button(page, "退出活动").click();
  await page.getByText(/退出后将失去本场资格/).waitFor();
  await shot(page, folder, "home-registration-leave");
  await button(page, "取消").click();
  await button(page, "关闭").click();
  await page.locator(".mh-guide").waitFor();
  assert(!test.requests.some((call) => call.method === "DELETE"));
}

async function entryLabels(page, casual) {
  const group = page.getByRole("navigation", { name: "活动入口" });
  await group.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  const later = group.locator('[data-status="upcoming"] span');
  await later.first().waitFor();
  const labels = await later.evaluateAll((nodes) =>
    nodes.map((el) => {
      const rects = document.createRange();
      rects.selectNodeContents(el);
      return {
        rows: new Set(Array.from(rects.getClientRects(), (rect) => Math.round(rect.top))).size,
        fits: el.scrollWidth <= el.clientWidth + 1,
        full: el.parentElement.title,
        short: el.innerText,
      };
    }),
  );
  for (const item of labels) {
    assert.equal(item.rows, 1);
    assert(item.fits && item.full && item.short && !item.short.startsWith("待 ·"));
  }
  if (casual) {
    const lines = await group
      .locator(".mh-slot")
      .evaluateAll((nodes) => nodes.map((el) => Math.round(el.getBoundingClientRect().top)));
    const counts = Array.from(new Set(lines), (top) => lines.filter((y) => y === top).length);
    assert.deepEqual(counts, page.viewportSize().width < 500 ? [3, 2] : [5]);
  }
  await shot(page, folder, casual ? "home-casual" : "home-hours");
}

async function ordinary(page, test) {
  await entryLabels(page, false);
  await registration(page, test);
  const { home } = test.event;
  const root = "/api/events/" + home.event_id;
  test.member[root + "/notifications"] = { ...home.notifications, next_cursor: null };
  await button(page, "全部通知").click();
  await page
    .locator(".mh-news-center")
    .getByText(home.notifications.items[0].title, { exact: true })
    .waitFor();
  await shot(page, folder, "home-notices");
  await back(page);
  const activities = structuredClone(examples()[root.slice(4) + "/activities"]);
  const { data } = activities.items.find((item) => item.kind === "checkin");
  data.checked_in_at = home.as_of;
  for (const entry of data.present) entry.at = home.as_of;
  test.member[root + "/activities"] = {
    ...activities,
    role: "member",
    onsite: false,
  };
  await page.locator('.mh-slot[data-kind="checkin"]').click();
  await page.getByText("东门签到", { exact: true }).waitFor();
  assert.equal(await page.getByText("打开签到大屏").count(), 0);
  await shot(page, folder, "home-checkin");
  await page.goBack();
  await page.locator(".mh-guide").waitFor();
  await activityQuestions(page, test);
}

async function activityQuestions(page, test) {
  const { home } = test.event;
  assert(home.assistants.activity && !home.assistants.people && home.recommend.state === "locked");
  const assistant = page.locator(".mh-profile + .mh-find:not(.mh-locked)");
  await assistant.getByText("问活动", { exact: true }).waitFor();
  await assistant.click();
  await page.waitForURL(origin + "/find?event=" + home.event_id);
  const chat = page.getByRole("region", { name: "活动助手", exact: true });
  const profile = chat.getByRole("link", { name: "去做画像", exact: true });
  await profile.waitFor();
  assert.equal(
    await profile.getAttribute("href"),
    "/chat?from=find&event=" + home.event_id + "&via=talk",
  );
  assert(await chat.getByLabel("输入框", { exact: true }).isEditable());
  assert(
    !test.requests.some(({ path }) => path.startsWith("/api/match/") || path.endsWith("/turns")),
  );
}

async function closed(page, test) {
  const { event } = test;
  await page.goto(origin + event.route + "#team");
  await page.getByText(/这个板块暂未开放/).waitFor();
  await shot(page, folder, "home-closed");
  await back(page);
  assert.equal(await page.locator('.mh-slot[data-kind="team"]').count(), 0);
  assert.equal(await page.locator(".mh-slot").count(), 5);
  await entryLabels(page, true);
  assert.equal(
    test.requests.some((r) => r.path.endsWith("/activities")),
    false,
  );
  await page.locator(".mh-action").click();
  await button(page, "换朋友回答").click();
  await shot(page, folder, "ice-next");
  await button(page, "看看追问").click();
  await shot(page, folder, "ice-followup");
  await button(page, "返回活动").click();
  assert(await page.locator(".mh-action").evaluate((el) => document.activeElement === el));
}

async function feedback(page, test) {
  const event = test.event;
  const path = "/api/events/" + event.home.event_id + "/activities/feedback";
  const initial = { version: 0, opinion: null, topic: null, state: "open" };
  test.member[path] = initial;
  await page.route("**" + path, async (route) => {
    if (route.request().method() === "GET") return route.fallback();
    const form = route.request().postDataJSON();
    assert.deepEqual(form, { version: 0, opinion: "again", topic: "venue" });
    test.member[path] = { ...form, state: "open", version: 1 };
    return route.fulfill({ json: test.member[path] });
  });
  await page.goto(origin + event.route);
  await button(page, "活动反馈").click();
  await page.getByLabel("还想再参加").check();
  await page.getByLabel("场地设施").check();
  await shot(page, folder, "home-feedback");
  await button(page, "提交反馈").click();
  await page.getByText("已保存，谢谢你的反馈。").waitFor();
  await shot(page, folder, "home-feedback-saved");
  await back(page);
  await button(page, "活动反馈").click();
  await button(page, "更新反馈").waitFor();
  assert(await page.getByLabel("场地设施").isChecked());
}

async function failure(page, test) {
  const { home, route } = test.event;
  const url = "**/api/events/" + home.event_id + "/home";
  await page.route(url, (request) => request.fulfill({ json: { ...home, event_id: "" } }));
  await page.goto(origin + route);
  await page.locator(".mh-wait").getByRole("alert").waitFor();
  await shot(page, folder, "home-retry");
  assert.equal(await page.locator(".mh-guide").count(), 0);
  await page.unroute(url);
  await button(page, "重试").click();
  await page.locator(".mh-guide").waitFor();
  assert.equal(await page.locator("main.mh").getAttribute("data-event-id"), home.event_id);
}

async function inspect(browser, fixtures, viewport) {
  const scenarios = [
    [
      1,
      false,
      async (page, test) => {
        await hero(page, test.event);
        await ordinary(page, test);
      },
    ],
    [1, true, closed],
    [4, false, feedback],
    [0, false, failure],
  ];
  for (const [stage, casual, action] of scenarios) {
    const test = fixtureFor(await eventFor(stage, casual));
    fixtures.use(test);
    await withReview(browser, viewport, test, true, (page) => action(page, test));
    console.info("主页交互通过", viewport.width, stage, casual);
  }
}

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
try {
  const fixtures = await openFixtures(browser);
  try {
    for (const viewport of viewports) await inspect(browser, fixtures, viewport);
  } finally {
    fixtures.close();
  }
} finally {
  await browser.close();
}
