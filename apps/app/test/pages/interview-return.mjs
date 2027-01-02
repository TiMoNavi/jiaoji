// 使用现有本地样例，终点只核对真实跳转地址，其他页面的装配由各自脚本覆盖。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { setup, finish, origin } from "./backend.mjs";
import { activityId, date, eventId, me, requestId } from "./fixtures.mjs";
import { preparePreview, previewPanel } from "./phase3/wizard.mjs";

const other = "a32ea8fe-1ac7-48bc-b5d2-665dcfe7c4e1";
const destinations = [
  [eventId, "talk", "/find?event=" + eventId],
  [
    other,
    "discover&direction=interest&kind=person",
    "/discover?event=" + other + "&via=discover&direction=interest&kind=person",
  ],
  [
    other,
    "team&activity=" + activityId + "&team=" + requestId + "&gap=1",
    "/discover?event=" +
      other +
      "&via=team&activity=" +
      activityId +
      "&team=" +
      requestId +
      "&gap=1",
  ],
  [other, "history", "/discover?event=" + other + "&via=history"],
  [other, "talk", "/events"],
];

function prepareActivities(data, id, ended) {
  const first = data["/events"].joined[0];
  const second = { ...first, id: other, code: "PAPER4", title: "虚构纸桥分享会" };
  if (ended) second.ends_at = "2031-01-18T01:00:00.000Z";
  data["/events"] = { organized: [], joined: [first, second] };
  const draft = data["/me/profile/draft"];
  const profile = data["/profiles/shiori/page"].profile;
  data["/match/events/" + id + "/needs"] = {
    default_visibility: "members",
    writable: true,
    items: [],
  };
  data["/me/profile/draft"] = {
    ...draft,
    event: ended ? null : { id, title: id === other ? second.title : first.title },
    profile: { ...draft.profile, layout: profile.layout, facts: profile.facts },
  };
  data["/events/" + id + "/home"] = {
    event_id: id,
    profile: { state: "published" },
    recommend: ended ? { state: "history", via: "history" } : { state: "available", via: "talk" },
    assistants: { people: true },
    slots: [{ kind: "team", status: "available" }],
    ended,
  };
  return first;
}

async function prepare({ page, data }, id, removed, ended) {
  const first = prepareActivities(data, id, ended);
  await preparePreview(page, data);
  await page.addInitScript(
    ({ owner, id }) => {
      sessionStorage.setItem("jiaoji-interview-step:" + owner + ":" + id, "review");
    },
    { owner: me.id, id },
  );
  await page.route(/\/api\/me\/profile\/publish(\?|$)/, (route) => {
    assert.equal(new URL(route.request().url()).search, "?event_id=" + id);
    data["/me"] = { ...me, profile_published_at: date };
    if (removed) data["/events"] = { organized: [], joined: [first] };
    return route.fulfill({
      json: {
        ...data["/me/profile/draft"],
        published_no: 1,
        public_page: false,
        public_profile: null,
      },
    });
  });
  await page.route(/\/(discover|events|inbox|find)(\?|$)/, (route) => {
    if (!route.request().isNavigationRequest()) return route.fallback();
    return route.fulfill({ contentType: "text/html", body: "<p>已回到原入口</p>" });
  });
}

async function verify(browser, viewport, [id, via, target]) {
  const test = await setup(browser, viewport);
  const { page } = test;
  try {
    await prepare(test, id, target === "/events", via === "history");
    const path = origin + "/chat?from=find&event=" + id + "&via=" + via;
    await page.goto(path);
    const dialog = await previewPanel(page);
    assert.equal(page.url(), path);
    await dialog.getByRole("button", { name: "确认并发布", exact: true }).click();
    await page.waitForURL(origin + target, { timeout: 12000 });
    assert(!test.calls.some((call) => call.key.endsWith("/turns")));
    await finish(test);
    console.info(
      viewport.width,
      "画像发布返回",
      via.split("&")[0],
      target === "/events" ? "移出后回列表" : "同场",
    );
  } finally {
    if (!page.isClosed()) await page.close();
  }
}

const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
  headless: true,
});
try {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ])
    for (const example of destinations) await verify(browser, viewport, example);
} finally {
  await browser.close();
}
