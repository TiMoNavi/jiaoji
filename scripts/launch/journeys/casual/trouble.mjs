import assert from "node:assert/strict";
import { joinTrip, openTrip } from "./event.mjs";
import {
  button,
  capture,
  invitation,
  manage,
  observation,
  participants,
  text,
  waitNotice,
} from "./shared.mjs";

const reason = "木栈道正在维修，这次晨行取消，请别跑空。下次日期确定后会重新发邀请。";

async function repeated(c, event) {
  const page = await joinTrip(c, event, "peer", "08-double", true);
  const next = button(page, "我的报名");
  await next.click();
  const record = page.locator(".mh-subpage");
  await record.getByRole("heading", { name: "我的报名", exact: true }).first().waitFor();
  await record.locator(".en-no-questions").waitFor();
  await capture(c, "peer", "08-record", "连点后打开我的报名，查看本场记录", record);
  await participants(c, event, ["peer"], "08-single");
  const actual =
    "连点两次，浏览器发出 " + event.joinRequests + " 次报名请求，主办方名单里有 1 条记录。";
  const gap = event.joinRequests === 1 ? "" : "网页没有拦下多余的请求。";
  await observation(c, "08-double", actual, "我的报名", gap);
  assert.equal(event.joinRequests, 1, actual);
}

async function cancel(c, event) {
  const page = await manage(c, event, "edit");
  await page.locator('#event-actions a[href="#event-cancel"]').click();
  const dialog = page.getByRole("dialog", { name: "确认取消活动？" });
  await text(dialog, "北岸观鸟晨行").waitFor();
  await dialog.getByText(/将通知 1 人/u).waitFor();
  const field = dialog.getByLabel("取消原因（选填）");
  await field.fill(reason);
  await capture(c, "host", "08-cancel", "填写取消原因，核对只通知这场晨行的一位报名者", field);
  await button(dialog, "确认取消活动").click();
  const banner = page.locator('.console-hero[data-stage="已取消"]');
  await text(banner, reason).waitFor();
  await capture(c, "host", "08-cancelled", "后台确认活动已取消并保留原记录", banner);
}

async function cancellationReceipt(c, event) {
  const notice = await waitNotice(c, "peer", event, "event_cancelled");
  const page = await c.go("peer", "/events#event-" + event.id);
  const card = page.locator("#event-" + event.id);
  const entry = card.locator(".mh-participation").filter({ hasText: notice.title });
  await capture(c, "peer", "08-message", "报名者从我的活动里收到这场晨行的取消通知", entry);
  await entry.click();
  await page.waitForURL((url) => url.pathname === event.invite);
  const cancelled = page.locator(".ev-cancelled");
  const why = cancelled.getByText(reason, { exact: false });
  const back = cancelled.getByRole("link", { name: "查看我的活动" });
  await why.waitFor();
  await capture(c, "peer", "08-reason", "打开通知，看到取消原因和返回我的活动的入口", back);
  await observation(c, "08-cancelled", await why.innerText(), await back.innerText());
  await back.click();
  await card.waitFor();
  const guest = await c.go("guest", event.invite);
  const heading = guest.getByRole("heading", { name: "活动已取消" });
  await capture(c, "guest", "08-closed-invite", "旧邀请只显示取消状态，不再接受报名", heading);
  assert.equal(await button(guest, "报名").count(), 0);
  assert.equal(await guest.getByText(reason).count(), 0, "访客不应看到只给报名者的取消原因");
}

export async function trouble(c) {
  const event = await openTrip(c, "incident");
  assert.notEqual(event.id, c.state.hack?.id);
  assert.notEqual(event.id, c.state.outing?.id);
  const result = await c.read("host", "/api/events/" + event.id);
  if (result.status !== "cancelled") {
    await repeated(c, event);
    await cancel(c, event);
  } else {
    assert.equal(result.cancellation?.reason, reason);
    assert.equal(event.joinRequests, 1);
    await c.login("peer", event.invite);
  }
  assert.equal((await invitation(c, "peer", event)).status, "cancelled");
  await cancellationReceipt(c, event);
}
