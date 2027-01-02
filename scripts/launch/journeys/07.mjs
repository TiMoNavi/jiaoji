import assert from "node:assert/strict";
import { joinTrip, openTrip } from "./casual/event.mjs";
import { exchange } from "./casual/plaza.mjs";
import {
  button,
  capture,
  guide,
  home,
  manage,
  participants,
  text,
  waitNotice,
} from "./casual/shared.mjs";

const recap =
  "谢谢大家一起走到旧码头！今天的手绘卡片留在相册里了，欢迎回看，也欢迎在原帖下约下一次散步。";

async function startQuestions(c, event) {
  const organizer = await manage(c, event, "timeline");
  const current = organizer.locator('.console-flow li[aria-current="step"] b');
  const step = organizer.locator(".console-flow li").filter({ hasText: "破冰" });
  if ((await step.getAttribute("aria-current")) !== "step") {
    await button(step, "切到这里").click();
    await button(organizer.getByRole("dialog"), "确认切换").click();
  }
  await capture(c, "host", "07-step", "现场步骤显示正在破冰", current.filter({ hasText: "破冰" }));
  const page = await c.go("walker", event.home);
  const action = guide(page, event).locator(".mh-action").filter({ hasText: "破冰" });
  await capture(c, "walker", "07-invited", "活动主页出现破冰问答入口", action);
  await action.click();
  return page.locator("dialog.ev-ice");
}

async function play(c, event) {
  const dialog = await startQuestions(c, event);
  const question = dialog.locator(".ev-ice-card h3");
  const topic = await question.textContent();
  assert.ok(topic);
  await capture(c, "walker", "07-turn", "先答第一题，回答只在现场交流", text(dialog, "你先来"));
  await button(dialog, "换朋友回答").click();
  await text(dialog, "朋友来答").waitFor();
  assert.equal(await question.textContent(), topic);
  await capture(c, "walker", "07-pass", "同一部手机交给朋友，仍是刚才那道题", question);
  await button(dialog, "看看追问").click();
  await text(dialog, "一起聊聊").waitFor();
  assert.notEqual(await question.textContent(), topic);
  await capture(c, "walker", "07-follow", "看追问，两个人一起聊", question);
  await button(dialog, "再来一题").click();
  await text(dialog, "你先来").waitFor();
  assert.notEqual(await question.textContent(), topic);
  await capture(c, "walker", "07-next", "换了新题，回到第一位答题人", question);
  await button(dialog, "返回活动").click();
  await dialog.waitFor({ state: "hidden" });
}

async function finishTrip(c, event) {
  const page = await manage(c, event, "edit");
  await page.locator('#event-actions a[href="#event-end"]').click();
  const dialog = page.getByRole("dialog", { name: "提前结束活动" });
  await text(dialog, "河岸散步局").waitFor();
  await button(dialog, "确认结束活动").click();
  await capture(
    c,
    "host",
    "07-end",
    "散步局结束，后台可以发回顾了",
    page.locator('a[href="#event-recap"]'),
  );
}

async function sendRecap(c, event) {
  const page = await manage(c, event);
  // 直接点击首页的发回顾会同时调用模型。打开同一个链接，使用页面提供的手填入口。
  const link = await page.locator('a[href="#event-recap"]').getAttribute("href");
  assert.equal(link, "#event-recap");
  await c.go("host", event.manage + link);
  const dialog = page.getByRole("dialog", { name: "发回顾" });
  const content = dialog.getByLabel("回顾内容");
  await content.fill(recap);
  assert.equal(await dialog.getByRole("checkbox").isChecked(), false);
  await capture(c, "host", "07-draft", "手写回顾，只给本场成员看", content);
  await button(dialog, "确认发送回顾").click();
  const saved = dialog.getByRole("status").filter({ hasText: "正文仅本场成员可见" });
  await saved.waitFor();
  await capture(c, "host", "07-sent", "已经保存回顾并提交站内通知", text(dialog, recap));
}

async function seeRecap(c, event) {
  const notice = await waitNotice(c, "walker", event, "announcement");
  const page = await c.go("walker", event.home);
  const ended = guide(page, event).locator(".mh-quest-top span").filter({ hasText: "活动已结束" });
  await capture(c, "walker", "07-after", "手动结束的散步局显示已结束，从通知查看回顾", ended);
  await button(page, "全部通知").click();
  const item = page.locator(".mh-news-item").filter({ hasText: notice.title }).first();
  await capture(c, "walker", "07-notice", "从全部通知里找到主办方的新公告", item);
  await item.click();
  const body = page.locator(".mh-copy");
  assert.equal(await body.innerText(), recap);
  await capture(c, "walker", "07-recap", "打开通知，读到主办方发来的完整回顾", body);
  const final = await home(c, "walker", event);
  assert.ok(final.ended);
  assert.equal(final.profile.state, "empty", "参加后应当仍没有画像");
}

async function onSite(c, event) {
  await joinTrip(c, event, "peer", "07-peer");
  await participants(c, event, ["walker", "peer"], "07-list");
  if (!event.played) {
    await play(c, event);
    event.played = true;
    await c.save();
  }
  if (!event.reacted) {
    await exchange(c, event);
    event.reacted = true;
    await c.save();
  }
  await finishTrip(c, event);
}

export async function casual(c) {
  const event = await openTrip(c, "outing");
  await joinTrip(c, event, "walker", "07-walker");
  const before = await home(c, "walker", event);
  assert.equal(before.profile.state, "empty", "这条线需要从没有画像的人开始");
  if (!before.ended) await onSite(c, event);
  assert.ok(event.played && event.reacted, "活动已经结束，缺少破冰或互动记录");
  if ((await home(c, "walker", event)).announcement !== recap) await sendRecap(c, event);
  await seeRecap(c, event);
}
