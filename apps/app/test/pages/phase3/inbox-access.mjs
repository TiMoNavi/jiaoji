import assert from "node:assert/strict";
import { Uuid } from "@jiaoji/schema";
import { origin } from "./backend.mjs";

export const inbox = "/api/contacts/inbox";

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
      return route.fulfill({ json: peerRows(data, searchParams.get("peer_id")) });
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
