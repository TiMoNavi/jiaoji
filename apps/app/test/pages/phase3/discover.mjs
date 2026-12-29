// node --import tsx apps/app/test/pages/phase3/discover.mjs <仓库外目录> [390|1440|both]
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { eventId } from "../fixtures.mjs";
import { openFixtures, origin } from "./backend.mjs";
import { outputFolder, reviewPage, sequence, shot, viewports } from "./capture.mjs";
import { discoveryExample, otherNeed, wireDiscovery } from "./discover-fixtures.mjs";
import { postbox } from "./discover-requests.mjs";
import { checkMasked } from "./meeting-contacts.mjs";

import {
  apply,
  avatar,
  button,
  card,
  cardReason,
  entrances,
  exact,
  link,
  openCards,
  openDrawer,
  openProfile,
  start,
  teamRoute,
  verifyNoPeople,
} from "./discover-controls.mjs";
import {
  filters,
  settings,
  team,
  withdrawal,
  withdrawDiscover,
  withdrawTeam,
} from "./discover-filters.mjs";
import {
  compose,
  interruptedIntroduction,
  privateCard,
  confirmedIntroduction,
} from "./discover-introduction.mjs";
import { waitForDelivery, undoBeforePlanet, stayOnFailure } from "./discover-departure.mjs";
import { write, expired, visibility } from "./discover-needs.mjs";

const [directory, width = "both"] = process.argv.slice(2);
assert(["390", "1440", "both"].includes(width));
const folder = await outputFolder(directory);

async function capture(page, name, selector) {
  const clipped = await page
    .locator(
      ".jd,.jd-grid,.jd-face,.jd-space,.jd-drawer-body,.jd-direction,.jd-summary,.jd-dialog,.jr-dialog",
    )
    .evaluateAll((nodes) =>
      nodes
        .filter((node) => node.clientWidth > 0 && node.scrollWidth > node.clientWidth + 1)
        .map((node) => node.className),
    );
  assert.deepEqual(clipped, [], "发现页有横向溢出");
  const label = "discover-" + name;
  const files = selector
    ? await sequence(page, folder, label, selector)
    : [await shot(page, folder, label)];
  console.info("发现页", files.join(" "));
}

async function locked(page, state) {
  const draft = state.test.event.home.profile.state === "draft";
  const via = draft ? teamRoute(state) + "&gap=0" : "discover&direction=interest&kind=person";
  await page.goto(start + via);
  await exact(page, "先发布画像，再用推荐").waitFor();
  const buttonName = draft ? "继续做画像" : "去完善画像";
  assert.equal(
    await link(page, buttonName).getAttribute("href"),
    "/chat?from=find&event=" + eventId + "&via=" + via,
  );
  assert.equal(await link(page, "先回活动，照常参加").getAttribute("href"), state.test.event.route);
  await entrances(page, false);
  await capture(page, draft ? "team-draft" : "unpublished");
  assert.equal(state.queries.length + state.checks.length + state.mailReads, 0);
  assert(
    !state.test.requests.some(
      (row) => row.path.includes("/match/") || row.path.endsWith("/activities"),
    ),
  );
}

async function unauthorized(page, state) {
  state.absent = state.test.event.home.profile.state === "empty";
  state.denied = !state.absent;
  if (state.absent) state.test.member["/api/events"].joined = [];
  await page.goto(start + "discover");
  const message = state.absent ? "活动不存在或尚未入场" : "请先加入这场活动";
  await exact(page, message).waitFor();
  await button(page, "重试").waitFor();
  assert.equal(await page.locator(".jd-summary,.jd-side").count(), 0);
  assert.equal(state.queries.length + state.checks.length + state.mailReads, 0);
  assert(state.failures.includes(state.absent ? 404 : 403));
  await capture(page, state.absent ? "not-admitted" : "forbidden");
}

async function details(page, state, source, review = false) {
  const before = state.checks.length;
  const panel = await openProfile(page, source);
  const paper = panel.locator(".profile-document");
  assert(state.checks.length > before);
  await checkMasked(panel, review);
  const text = await paper.innerText();
  const facts = state.peer.facts;
  for (const expected of [
    "林禾",
    facts[0].data.headline,
    "转弯手环",
    "桥下的十分钟",
    facts.at(-1).data.description,
  ]) {
    assert(text.includes(expected), "画像缺少公开内容 " + expected);
  }
  assert.equal(text.includes(otherNeed), !review);
  assert(!text.includes(state.needs.items[0].text));
  const need = exact(paper.locator("#event-needs"), otherNeed);
  if (review) assert.equal(await need.count(), 0);
  else await need.waitFor();
  assert.equal(await button(panel, "想认识").count(), Number(!review));
  assert.equal(await button(panel, "已认识").count(), Number(!review));
  await capture(
    page,
    "profile-" + source,
    source === "card" ? "dialog[open] .profile-document" : undefined,
  );
  await button(panel, "关闭").click();
  await panel.waitFor({ state: "hidden" });
  return text;
}

async function visibleHighlights(page, expected) {
  await page.evaluate(() => document.fonts.ready.then(() => true));
  const highlights = card(page).locator(".sheet-highlights");
  const need = highlights.locator('[id$="-needs"] .interest-title:visible');
  const story = highlights.locator(".timeline-copy h3:visible");
  // 卡片按可用高度整栏排版。隐藏的需要仍能从完整画像打开，不能拿它当刷卡凭证。
  await need.or(story).first().waitFor();
  if (await need.isVisible()) {
    await exact(highlights.locator('[id$="-needs"]'), "这场想找").waitFor();
    assert.equal(await need.innerText(), otherNeed);
  }
  if (await story.isVisible()) assert.equal(await story.innerText(), expected.timeline[0].title);
}

async function browse(page, state, capture) {
  await openCards(page, state);
  const id = state.checks.at(-1);
  const detail = state.records.get(id);
  await cardReason(card(page), "你们互补在哪", detail.brief.reason);
  assert.deepEqual(detail.card.needs, [otherNeed]);
  await visibleHighlights(page, detail.card);
  assert.equal(await link(page, "返回活动").getAttribute("href"), state.test.event.route);
  await capture(page, "feed", ".jd-summary");
  assert.equal(await details(page, state, "card"), await details(page, state, "avatar"));
  assert(
    state.checks.every((value) => value === id),
    "两次打开都应复核同一条本场推荐",
  );
  const profile = await openProfile(page, "card");
  await button(profile, "已认识").click();
  await page.getByText("已标记认识，本场不再推荐。").waitFor();
  assert.deepEqual(state.reactions, [{ id, reaction: "known" }]);
  assert.deepEqual(state.sent, []);
  await capture(page, "known");
  await verifyNoPeople(page, state);
}

async function dismiss(page, state, capture) {
  await openCards(page, state);
  const panel = await openDrawer(page);
  await button(panel, "兴趣相同").click();
  await button(panel, "已签到").click();
  const before = state.queries.length;
  await button(panel, "关闭").click();
  await panel.waitFor({ state: "hidden" });
  assert.equal(state.queries.length, before);
  assert.equal(page.url(), start + "discover");
  await openDrawer(page);
  for (const label of ["兴趣相同", "已签到", "还没组队"])
    assert.equal(await button(panel, label).getAttribute("aria-pressed"), "false");
  await capture(page, "drawer", ".jd-drawer-body");
  await apply(page);
  await avatar(page).waitFor();
  assert.equal(state.queries.length, before);
  await link(page, "返回活动").click();
  await page.waitForURL(origin + state.test.event.route);
}

async function undo(page, state, capture) {
  await openCards(page, state);
  const id = state.checks.at(-1);
  const panel = await compose(page, state, "写完还没想好，关掉先不发。");
  await button(panel, "换一种说法").click();
  await panel.getByText("AI 暂时没写好，可以自己写，或换一种说法。").waitFor();
  assert.deepEqual(
    state.topic.attempts.map((draft) => draft.variant),
    [0, 1],
  );
  assert.equal(await panel.getByLabel("申请理由").inputValue(), "写完还没想好，关掉先不发。");
  await button(panel, "关闭").click();
  await panel.waitFor({ state: "hidden" });
  await avatar(page).waitFor();
  assert.equal(state.checks.at(-1), id);
  assert(await button(page, "想认识").isEnabled());
  assert.deepEqual(state.sent, []);
  assert.deepEqual(state.reactions, []);
  await capture(page, "undo");
  await sendAgain(page, state);
}

async function sendAgain(page, state) {
  state.send = true;
  const isSend = (request) =>
    request.method() === "POST" && new URL(request.url()).pathname === postbox;
  const release = Promise.withResolvers();
  await page.route("**" + postbox, async (route) => {
    if (isSend(route.request())) await release.promise;
    await route.fallback();
  });
  try {
    const form = await compose(page, state, "想和你核对一段步行路线。");
    await Promise.all([page.waitForRequest(isSend), button(form, "发送申请").click()]);
    await exact(form, "正在处理…").waitFor();
    await page.keyboard.press("Escape");
    assert(await form.isVisible());
    assert.equal(await page.locator(".jd-summary").count(), 1);
    assert.equal(state.sent.length, 0);
  } finally {
    release.resolve();
  }
  await button(page, "补一句").waitFor();
  assert.equal(state.sent.length, 1);
  assert.equal(state.sent[0].message, "想和你核对一段步行路线。");
}

async function history(page, state) {
  await page.goto(start + teamRoute(state));
  await exact(page, "本场活动已结束").waitFor();
  assert.equal(state.queries.length, 0);
  await capture(page, "ended");
  for (const via of ["discover", "history"]) {
    await page.goto(start + via);
    await exact(page, "本场回顾").waitFor();
    await avatar(page).waitFor();
    await cardReason(card(page), "曾经看过");
    assert.equal(await card(page).locator('[id$="-needs"]').count(), 0);
    await entrances(page, false);
    assert.equal(await page.locator(".jd-yes,.jd-cloud,.jd-act,.jd-drawer").count(), 0);
    assert.equal(await page.locator(".jd-responses,.jd-direction").count(), 0);
    assert.equal(await button(page, "被推荐设置").count(), 0);
  }
  await capture(page, "history");
  await details(page, state, "review", true);
  await expired(page, state, capture);
  assert.equal(state.mailReads, 0);
}

function checked(state, errors) {
  if (state.errors.length) throw state.errors[0];
  const requests = state.test.requests;
  assert(
    requests.some((row) => row.path === "/api/events" && row.signed),
    "未访问本机示例接口",
  );
  assert.deepEqual(
    requests.filter((row) => row.status >= 400),
    [],
  );
  const expected = [...state.failures];
  for (const message of errors) {
    const status = message.match(/^控制台错误 Failed to load resource:.*\b(403|404|503)\b/);
    const found = expected.indexOf(Number(status?.[1]));
    assert(found >= 0, message);
    expected.splice(found, 1);
  }
}

async function inspect(browser, fixtures, viewport, phase, run) {
  const state = await discoveryExample(phase);
  fixtures.use(state.test);
  const { page, errors } = await reviewPage(browser, viewport, {
    signed: true,
    when: state.test.event.home.as_of,
  });
  try {
    await wireDiscovery(page, state);
    await run(page, state, capture);
    checked(state, errors);
  } catch (error) {
    console.error("发现页检查未通过", viewport.width, run.name, errors);
    throw state.errors[0] ?? error;
  } finally {
    await page.close();
  }
}

const cases = [
  [0, locked],
  [1, locked],
  [0, unauthorized],
  [2, unauthorized],
  [2, browse],
  [2, filters],
  [2, dismiss],
  [2, undo],
  [2, waitForDelivery],
  [2, undoBeforePlanet],
  [2, stayOnFailure],
  [2, team],
  [2, privateCard],
  [2, confirmedIntroduction],
  [2, interruptedIntroduction],
  [2, withdrawal],
  [2, withdrawDiscover],
  [2, withdrawTeam],
  [2, settings],
  [2, visibility],
  [2, write],
  ["forum", write],
  [4, history],
];
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
try {
  const fixtures = await openFixtures(browser);
  try {
    for (const viewport of viewports) {
      if (width !== "both" && width !== String(viewport.width)) continue;
      for (const [phase, run] of cases) await inspect(browser, fixtures, viewport, phase, run);
    }
  } finally {
    fixtures.close();
  }
} finally {
  await browser.close();
}
