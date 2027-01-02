import assert from "node:assert/strict";
import { Uuid } from "@jiaoji/schema";
import { origin } from "./backend.mjs";
import { reviewPage } from "./capture.mjs";
import { checkTopics, drafts, topics, topicExample } from "./discover-topics.mjs";
import { checkMasked, contactPath, eventContacts, expectedFailure } from "./meeting-contacts.mjs";

export const inbox = "/api/contacts/inbox";
const headers = { "cache-control": "private, no-store" };

export async function wireIncomingContact(page, data, viewer, profile) {
  const request = data.incoming[0];
  const peer = request.requesterId;
  const path = origin + "/api" + contactPath(peer, profile.owner.handle);
  await page.route(
    (url) => url.origin + url.pathname === path,
    (route) => {
      assert.equal(route.request().method(), "GET");
      assert.equal(request.status, "pending");
      assert.equal(request.targetId, viewer);
      assert.equal(request.requesterHandle, profile.owner.handle);
      const json = eventContacts(new URL(route.request().url()), {
        viewer,
        peer,
        profile,
        grant: request.id,
        state: "incoming",
      });
      return route.fulfill({ json, headers });
    },
  );
}

export async function checkIncomingProfile(page, row, request, email) {
  const button = (root, name) => root.getByRole("button", { name, exact: true });
  await button(row, "完整画像").click();
  const dialog = page.getByRole("dialog");
  await checkMasked(dialog);
  await button(dialog, "同意").waitFor();
  assert.equal(await dialog.getByText(email).count(), 0);
  const note = await dialog.locator(".jj-received-note").textContent();
  assert.equal(note, "TA 想认识你" + request.message);
  await button(dialog, "关闭").click();
  await dialog.waitFor({ state: "hidden" });
}

export async function composeByHand(page, test, url, source, peer) {
  const topic = topicExample(source, test.member[test.pagePath].profile, peer);
  await page.route(origin + topics, (route) => {
    assert.equal(route.request().method(), "POST");
    return route.fulfill({ json: topic.read(route.request().postDataJSON()), headers });
  });
  await page.route(origin + drafts, (route) => {
    assert.equal(route.request().method(), "POST");
    const json = topic.fail(route.request().postDataJSON());
    return route.fulfill({ status: 503, json, headers });
  });
  await page.goto(url);
  await checkTopics(page.locator(".mail-compose"), { topic });
  assert.equal(topic.attempts.length, 1);
}

export async function reviewInbox(browser, viewport, test, run, offlineDraft) {
  const actor = await reviewPage(browser, viewport, { when: test.event.home.as_of, signed: true });
  const { page, errors } = actor;
  try {
    if (offlineDraft) expectedFailure(actor, origin + drafts, 503);
    await wirePeerInbox(page, test.member[inbox]);
    await run(page, test);
    assert(test.requests.length > 0, "未访问本机示例接口，请检查 API_ORIGIN 和页面端口");
    assert.deepEqual(
      test.requests.filter((row) => row.status >= 400),
      [],
      "存在未登记的本机接口",
    );
    assert.deepEqual(errors, []);
  } catch (error) {
    console.error("收件箱检查未通过", viewport.width, run.name, errors);
    throw error;
  } finally {
    await page.close();
  }
}

export function peerRows(data, id) {
  assert(Uuid.safeParse(id).success);
  return {
    incoming: data.incoming.filter((item) => item.requesterId === id),
    outgoing: data.outgoing.filter((item) => item.targetId === id),
    contacts: data.contacts.filter((item) => item.user_id === id),
  };
}

export async function wirePeerInbox(page, data) {
  await page.route(
    (url) => url.origin === origin && url.pathname === inbox && url.searchParams.has("peer_id"),
    (route) => {
      assert.equal(route.request().method(), "GET");
      const { searchParams } = new URL(route.request().url());
      assert.equal(searchParams.size, 1);
      return route.fulfill({ json: peerRows(data, searchParams.get("peer_id")), headers });
    },
  );
}

function afterRead(page, path, action) {
  const received = page.waitForResponse(
    (response) =>
      response.url() === origin + path && response.request().method() === "GET" && response.ok(),
  );
  return Promise.all([received, action()]);
}

// 让当前联系人滚出视野后更改授权。回到这一项时旧内容应收起，直到新的整批读取完成。
export async function checkReentry(page, data, row) {
  const area = page.locator(".mail-page");
  const region = row.locator("[data-message]");
  await area.evaluate((element) => element.scrollTo(0, element.scrollHeight));
  await region.getByRole("status").waitFor({ state: "attached" });
  assert.equal(await region.locator(".mail-channels").count(), 0);
  const [prior] = data.contacts;
  data.contacts = [{ ...prior, channels: [] }];
  await afterRead(page, inbox + "?peer_id=" + prior.user_id, () =>
    area.evaluate((element) => element.scrollTo(0, 0)),
  );
  await region.getByRole("alert").waitFor();
  assert.equal(await region.locator(".mail-channels").count(), 0);
  data.contacts = [prior];
  await afterRead(page, inbox, () =>
    page.getByRole("button", { name: "刷新收件箱", exact: true }).click(),
  );
  await region.locator(".jj-friend-channels").waitFor();
}

export async function checkFriendsTab(page) {
  const tab = page.locator(".mail-tabs").getByRole("button", { name: "好友", exact: true });
  await afterRead(page, inbox, () => tab.click());
  assert.equal(await tab.getAttribute("aria-pressed"), "true");
  const list = page.locator('.mail-list[aria-busy="false"]');
  await list.getByText("你们已是好友，TA 暂未设置好友可见的联系方式。", { exact: true }).waitFor();
  assert.equal(await list.locator(".mail-note,.jj-friend-channels").count(), 0);
}
