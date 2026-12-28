// node --import tsx apps/app/test/pages/phase3/inbox.mjs <仓库外目录> [390|1440|both]
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DEFAULT_PENDING_LIMIT, ApplicationDraftInput, PersonDetail } from "@jiaoji/schema";
import { chromium } from "playwright";
import { eventId } from "../fixtures.mjs";
import { fixtureFor, openFixtures, origin } from "./backend.mjs";
import { outputFolder, shot, viewports, withReview } from "./capture.mjs";
import { eventFor } from "./events.mjs";
import { profileFor } from "./profiles.mjs";

const [directory, width = "both"] = process.argv.slice(2);
assert(["390", "1440", "both"].includes(width));
const folder = await outputFolder(directory);
const peer = profileFor("plain", "event");
const target = "2c3591db-51fe-4713-8404-00ec4f177319";
const grant = "f98f7dbc-fba1-4a39-84bb-42ddfbaf9fd9";
const recommendation = "c4e61c6d-d4e5-4bc2-a863-3d5755e61bb4";
const email = "demo@exchange.example.test";
const inbox = "/api/contacts/inbox";
const requests = "/api/contacts/requests";
const meeting = "/api/match/events/" + eventId + "/meetings/" + grant;
const locate = "/inbox?event_id=" + eventId + "&grant_id=" + grant;
const compose =
  "/inbox?event_id=" + eventId + "&target_id=" + target + "&recommendation_id=" + recommendation;
const button = (root, name) => root.getByRole("button", { name, exact: true });
const exact = (root, text) => root.getByText(text, { exact: true });
const active = (page) => page.locator('.mail-card[aria-current="true"]');

function connection() {
  return {
    grant_id: grant,
    user_id: target,
    name: peer.owner.displayName,
    channels: [{ kind: "email", label: "邮箱", value: email }],
  };
}

function invitations() {
  const names = [peer.owner.displayName, "齐夏", "方筝", "田舟", "林澈"];
  const greetings = [
    "想和你聊聊路线图，明天一起沿河走一段吗？",
    "你做过三折页吗？",
    "能一起试试纸桥的结构吗？",
    "想讨论无障碍路线。",
    "地图配色真好看。",
  ];
  return Array.from({ length: DEFAULT_PENDING_LIMIT }, (_, index) => ({
    id: index ? randomUUID() : grant,
    requesterId: index ? randomUUID() : target,
    requesterName: names[index] ?? "同场成员" + (index + 1),
    requesterHandle: index ? null : peer.owner.handle,
    event_id: eventId,
    message: greetings[index] ?? "想一起试走这条步行路线。",
    supplemented: false,
    avatar_url: null,
    status: "pending",
    createdAt: new Date(Date.UTC(2031, 8, 16, 1, index)).toISOString(),
  }));
}

async function example(phase) {
  const event = await eventFor(phase);
  const test = fixtureFor(event, "simple");
  const entry = test.member["/api/events"].joined[0];
  entry.starts_at = "2031-09-16T00:00:00.000Z";
  entry.ends_at = "2031-09-16T10:00:00.000Z";
  test.member[inbox].pending_limit = DEFAULT_PENDING_LIMIT;
  test.member["/api/match/people/" + target] = PersonDetail.parse({
    page: peer,
    facts: [],
    brief: {
      id: target,
      name: peer.owner.displayName,
      handle: peer.owner.handle,
      recommendation_id: recommendation,
    },
  });
  test.member[meeting] = { answer: "unknown" };
  return test;
}

async function capture(page, name) {
  const area = page.locator(".mail-page");
  await area.evaluate((element) => element.scrollTo(0, 0));
  const mask = await page.addStyleTag({
    content:
      '.jj-friend-channels,.profile-document #contact,.qr-list,img[alt*="二维码"]{display:none!important}',
  });
  try {
    assert(!(await page.locator("body").innerText()).includes(email), "截图出现联系渠道");
    console.info("收件箱", await shot(page, folder, "inbox-" + name));
  } finally {
    await mask.evaluate((node) => node.remove());
  }
  const clipped = await page
    .locator(".mail-page,.mail-card,.mail-tabs,.mail-buttons")
    .evaluateAll((nodes) =>
      nodes.some((node) => node.clientWidth > 0 && node.scrollWidth > node.clientWidth + 1),
    );
  assert(!clipped, "收件箱出现横向溢出");
}

const reason = "你们都在设计步行路线，也都想让地图对更多人有用。";
const card = {
  tagline: "做可读、好走的城市地图",
  identity: ["地图设计师"],
  work: ["手绘步行地图", "无障碍导览"],
  offers: ["地图配色"],
  needs: ["帮忙试走的朋友"],
};

async function checkIncoming(page, data) {
  await page.route(origin + inbox + "?peer_id=" + target, (route) => {
    assert.equal(route.request().method(), "GET");
    const incoming = data.incoming.filter((item) => item.requesterId === target);
    assert.equal(incoming.length, 1);
    return route.fulfill({ json: { incoming, outgoing: [], contacts: [] } });
  });
  await page.route(origin + "/api/match/people/**", (route) => {
    const url = new URL(route.request().url());
    const id = url.pathname.split("/").at(-1);
    const row = data.incoming.find((item) => item.requesterId === id);
    assert(row);
    assert.equal(route.request().method(), "GET");
    assert.deepEqual(
      [...url.searchParams],
      [
        ["event_id", eventId],
        ["grant_id", row.id],
      ],
    );
    const brief = { id, name: row.requesterName };
    const view = id === target ? { brief: { ...brief, reason }, card, page: peer } : { brief };
    return route.fulfill({ json: PersonDetail.parse({ ...view, facts: [] }) });
  });
}

async function decisionHandler(page, data) {
  const writes = [];
  await page.route(origin + requests + "/*", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1);
    const input = route.request().postDataJSON();
    writes.push([route.request().method(), id, input]);
    const row = data.incoming.find((row) => row.id === id);
    assert(row);
    if (input.decision) row.status = input.decision;
    if (input.decision === "accepted") data.contacts = [connection()];
    return route.fulfill({ json: { id, status: row.status } });
  });
  return writes;
}

async function receive(page, test) {
  const data = test.member[inbox];
  data.incoming = invitations();
  const writes = await decisionHandler(page, data);
  await checkIncoming(page, data);
  await page.goto(origin + locate);
  await exact(page, "还有 " + DEFAULT_PENDING_LIMIT + " 条申请待处理").waitFor();
  assert.equal(await page.getByText(email).count(), 0);
  await exact(active(page), data.incoming[0].message).waitFor();
  assert.equal(await exact(active(page), reason).count(), 0);
  await exact(active(page), card.tagline).waitFor();
  await capture(page, "pending");
  await button(active(page), "完整画像").click();
  const dialog = page.getByRole("dialog");
  await dialog.locator(".profile-document").waitFor();
  assert.equal(await dialog.getByText(email).count(), 0);
  assert(
    (await dialog.locator(".jj-received-note").textContent()).endsWith(data.incoming[0].message),
  );
  await button(dialog, "关闭").click();
  await dialog.waitFor({ state: "hidden" });
  const second = page.locator(".mail-card").filter({ hasText: "齐夏" });
  await button(second, "先放着").click();
  await exact(second, "已先放着").waitFor();
  await exact(second, "已暂放，TA 不会收到提醒").waitFor();
  assert.equal(await button(second, "先放着").count(), 0);
  await button(second, "同意").waitFor();
  await exact(page, "还有 " + DEFAULT_PENDING_LIMIT + " 条申请待处理").waitFor();
  assert.deepEqual(writes, [["PATCH", data.incoming[1].id, { action: "defer" }]]);
  await exact(active(page), "同意后，双方能看到彼此愿意给好友看的联系方式。").waitFor();
  await button(active(page), "同意").click();
  await active(page).locator(".jj-friend-channels").waitFor();
  assert(await exact(active(page), email).isVisible());
  assert.deepEqual(writes[1], ["PATCH", grant, { decision: "accepted" }]);
  assert.equal(writes.length, 2);
  assert.equal(await page.locator(".mail-backlog").count(), 0);
  await capture(page, "connected");
  await checkHidden(page, data);
}

async function checkHidden(page, data) {
  await active(page).locator(".jj-friend-channels").scrollIntoViewIfNeeded();
  data.contacts[0].channels = [];
  await page.waitForResponse(origin + inbox, { timeout: 48_000 });
  await exact(active(page), "你们已是好友，TA 暂未设置好友可见的联系方式。").waitFor();
  await capture(page, "hidden");
  assert.equal(await page.getByText(email).count(), 0);
}

async function outgoingHandler(page, test) {
  const writes = [];
  await page.route(origin + requests, (route) => {
    const body = route.request().postDataJSON();
    writes.push([route.request().method(), body]);
    test.member[inbox].outgoing = [
      {
        id: grant,
        targetId: target,
        targetName: peer.owner.displayName,
        event_id: eventId,
        recommendation_id: recommendation,
        message: body.message,
        status: "sent",
        createdAt: "2031-09-16T05:20:00.000Z",
        avatar_url: null,
      },
    ];
    return route.fulfill({
      status: 201,
      json: { id: grant, status: "pending", already_sent: false },
    });
  });
  return writes;
}

async function send(page, test) {
  const writes = await outgoingHandler(page, test);
  await page.route(origin + "/api/conversations/drafts/application", (route) => {
    const input = ApplicationDraftInput.parse(route.request().postDataJSON());
    assert.equal(input.recommendation_id, recommendation);
    assert.equal(input.target_id, target);
    assert.equal(input.event_id, eventId);
    // 只有手写路线需要离线核对，用缺字段的结果触发起草失败。
    return route.fulfill({ json: {} });
  });
  await page.goto(origin + compose);
  await page.getByText("AI 暂时没写好，可以自己写，或换一种说法。").waitFor();
  const input = page.getByRole("textbox", { name: "申请理由" });
  await input.fill("先写一行草稿");
  assert.equal(writes.length, 0);
  const message = "想听听你怎么选步行路线，可以一起走一段吗？";
  await input.fill(message);
  assert.equal(writes.length, 0);
  await capture(page, "compose");
  await button(page, "发送申请").click();
  await page.getByRole("link", { name: "已发送，查看发出的申请" }).click();
  await exact(active(page), "已发送").waitFor();
  assert.equal(writes.length, 1);
  const requestId = writes[0][1].request_id;
  assert.match(requestId, /^[a-f0-9-]{36}$/);
  assert.deepEqual(writes[0], [
    "POST",
    {
      request_id: requestId,
      target_id: target,
      event_id: eventId,
      recommendation_id: recommendation,
      message,
    },
  ]);
  assert.equal(await page.getByText("已跳过").count(), 0);
  assert.equal(await page.locator(".mail-channels").count(), 0);
  await capture(page, "sent");
}

async function editHandler(page, test) {
  const data = test.member[inbox];
  const writes = [];
  data.outgoing = [
    {
      id: grant,
      targetId: target,
      targetName: peer.owner.displayName,
      event_id: eventId,
      recommendation_id: recommendation,
      status: "pending",
      message: "想和你一起核对步行路线。",
      supplemented: false,
      createdAt: "2031-09-16T05:20:00.000Z",
      avatar_url: null,
    },
  ];
  test.member["/api/match/people/" + target].card = card;
  await page.route(origin + requests + "/" + grant, (route) => {
    const input = route.request().postDataJSON();
    writes.push([route.request().method(), input]);
    if (input.action === "withdraw") data.outgoing = [];
    else {
      const row = data.outgoing[0];
      assert.equal(input.action, "append");
      assert(!row.supplemented);
      row.message += "\n" + input.message;
      row.supplemented = true;
    }
    const status = data.outgoing.length ? "pending" : "revoked";
    return route.fulfill({ json: { id: grant, status } });
  });
  return writes;
}

async function modifyOutgoing(page, test) {
  const writes = await editHandler(page, test);
  await page.goto(origin + locate);
  await button(active(page), "补一句").click();
  const input = page.getByRole("textbox", { name: "补充留言" });
  assert.equal(await input.inputValue(), "");
  await capture(page, "append");
  const message = "你好，想聊聊你做过的无障碍导览。";
  await input.fill(message);
  await button(active(page), "发送补充").click();
  await exact(active(page), "想和你一起核对步行路线。\n" + message).waitFor();
  assert.equal(await button(active(page), "补一句").count(), 0);
  await button(active(page), "撤回").click();
  assert.deepEqual(writes, [["PATCH", { action: "append", message }]]);
  await button(active(page), "确认撤回").click();
  await page.getByText("还没有发出好友申请").waitFor();
  assert.deepEqual(writes.slice(1), [["PATCH", { action: "withdraw" }]]);
  await capture(page, "withdrawn");
}

async function feedback(page, test) {
  const data = test.member[inbox];
  data.incoming = [{ ...invitations()[0], status: "accepted" }];
  data.contacts = [connection()];
  const writes = [];
  await page.route(origin + meeting, (route) => {
    if (route.request().method() === "GET") return route.fallback();
    const body = route.request().postDataJSON();
    writes.push([route.request().method(), body]);
    test.member[meeting] = body;
    return route.fulfill({ json: body });
  });
  await page.goto(origin + locate);
  await button(active(page), "见面反馈").click();
  const radio = (name) => page.getByRole("radio", { name, exact: true });
  await radio("暂不回答").waitFor();
  assert(await radio("暂不回答").isChecked());
  assert.equal(writes.length, 0);
  for (const name of ["没聊", "聊了没帮助", "聊了有帮助"]) {
    await radio(name).check();
    await button(page, "保存我的反馈").click();
    await exact(page, "已保存，可修改").waitFor();
  }
  assert.deepEqual(
    writes,
    ["not_met", "not_helpful", "helpful"].map((answer) => ["PUT", { answer }]),
  );
  await capture(page, "feedback");
  await page.reload();
  await button(active(page), "见面反馈").click();
  await radio("聊了有帮助").waitFor();
  assert(await radio("聊了有帮助").isChecked());
  await retention(page, data);
}

async function retention(page, data) {
  data.incoming = [];
  await button(page, "刷新收件箱").click();
  await page.getByText("这条申请已更新或失效").waitFor();
  assert.equal(await page.getByText(email).count(), 0);
  await page.goto(origin + "/inbox?tab=contacts&grant_id=" + grant);
  await active(page).locator(".jj-friend-channels").waitFor();
  assert(await exact(active(page), email).isVisible());
  assert.equal(await button(page, "好友").getAttribute("aria-pressed"), "true");
  assert.equal(await button(page, "见面反馈").count(), 0);
  assert.equal(await page.locator(".mail-note").count(), 0);
  await capture(page, "retained");
}

async function inspect(browser, fixtures, viewport) {
  for (const [phase, review] of [
    [2, receive],
    [2, modifyOutgoing],
    [2, send],
    [4, feedback],
  ]) {
    const test = await example(phase);
    fixtures.use(test);
    await withReview(browser, viewport, test, true, (page) => review(page, test));
  }
}

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
try {
  const fixtures = await openFixtures(browser);
  try {
    for (const viewport of viewports) {
      if (width === "both" || width === String(viewport.width))
        await inspect(browser, fixtures, viewport);
    }
  } finally {
    fixtures.close();
  }
} finally {
  await browser.close();
}
