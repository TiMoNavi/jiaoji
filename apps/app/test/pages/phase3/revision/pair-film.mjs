/** 镜头只录申请与同意。两边获准的渠道仅在结束录制后用接口核对。 */
import { join } from "node:path";
import { check } from "../../invitation-live-api.mjs";
import { outputFolder } from "../capture.mjs";
import { recordFlow } from "../movie.mjs";
import { swipe } from "./dual.mjs";
import { checkReplay, startRoom, fillNeeds } from "../revision-4/contact-pair.mjs";
import { confirmTopics } from "./draft-probe.mjs";
import {
  acceptOnce,
  checkIncoming,
  composer,
  observeApplications,
  profile,
  replayDraft,
  sendChecked,
  verifyFriend,
} from "./application.mjs";
import { button, click, exclude, findUrl, fits, label, visit } from "./sandbox.mjs";

const unsafe =
  /127\.0\.0\.1|localhost|https?:|@|\d{7}|[a-z]:\\|二维码|微信号|手机号|邮箱|[a-z]+[-_a-z]*\d{4}/iu;

export async function checkFrame(page, peers) {
  await fits(page);
  const text = await page.locator("body").innerText();
  const fields = await page
    .locator("textarea:visible,input:visible")
    .evaluateAll((items) => items.map((item) => item.value).join("\n"));
  // 只允许说明书中的锁定提示，好友明文和真实图片仍然不能进入刷卡录屏。
  const content = text.replaceAll("邮箱：同意后可看", "") + "\n" + fields;
  exclude(content, ...peers.map((person) => person.contact));
  check(!unsafe.test(content), "页面上有不宜公开的内容");
  const forbidden =
    "canvas,img[alt*=二维码],.qr-list,.jj-friend-channels,.contact-links button:not([data-locked]),.contact-links a,.contact-links span,.mail-channels";
  check(!(await page.locator(forbidden).count()), "请避开联系方式和二维码区域");
}

function takeShot(folder, peers) {
  return async (page, delay, name) => {
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await checkFrame(page, peers);
    await page.waitForTimeout(delay);
    await checkFrame(page, peers);
    if (name) await page.screenshot({ path: join(folder, "390-round-4-" + name + ".png") });
  };
}

export async function inspectDraft(page, form, draft, hold, replay) {
  await confirmTopics(form, replay, true, draft);
  const field = form.getByRole("textbox", { name: "申请理由" });
  check((await field.inputValue()) === draft.message, "申请窗未显示已核对的起草结果");
  await hold(page, 2400, "application");
  const reference = form.locator(".jj-opening-basis summary");
  await reference.click();
  await label(form, "你这场想找「" + draft.need + "」").waitFor();
  await label(form, "你写的「" + draft.mine + "」").waitFor();
  await label(form, "TA 写的「" + draft.theirs + "」").waitFor();
  await hold(page, 2600, "sources");
  await reference.click();
  await hold(page, 1100);
}

async function recordSender(actor, other, room, draft, hold) {
  const { page } = actor;
  const card = button(page, "看" + other.name + "的完整画像");
  await card.waitFor();
  await hold(page, 1800, "card");
  const tracker = observeApplications(page);
  const replay = await replayDraft(actor, room, other, draft);
  try {
    await swipe(page, 1);
    await inspectDraft(page, composer(page), draft, hold, replay);
    const id = await sendChecked(actor, other, room, draft.message, tracker, replay);
    await card.waitFor({ state: "hidden" });
    await hold(page, 1700, "sent");
    return id;
  } finally {
    tracker.close();
    await replay.close();
  }
}

async function recordReceiver(actor, other, room, message, id, hold, focus) {
  const { page } = other;
  await page.bringToFront();
  await visit(page, findUrl(room.id));
  await checkIncoming(page, actor, message);
  await checkFrame(page, [actor, other]);
  await focus(page);
  await hold(page, 3600, "incoming");
  const controls = page.locator(".jd-arrival-actions");
  const note = page.locator(".jd-arrival-note > span:last-child");
  if (await note.evaluate((node) => node.scrollHeight > node.clientHeight + 1)) {
    await click(controls, "完整画像");
    const detail = profile(page, actor);
    await detail.waitFor();
    const reason = await detail.locator(".jj-received-note").textContent();
    check(reason.endsWith(message), "来件全文缺少原申请理由");
    await hold(page, 2500, "incoming-full");
    await click(detail, "关闭");
  }
  await acceptOnce(actor, other, room, id, controls);
  await label(page, "你和" + actor.name + "已是好友。").waitFor();
  await hold(page, 2400, "accepted");
}

export async function film(host, actor, other, directory, approvedDraft) {
  const draft = checkReplay(approvedDraft);
  const peers = [actor, other, host];
  exclude(draft, ...peers.map((person) => person.contact));
  const room = await startRoom(host, actor, other);
  await fillNeeds(room, actor, other);
  const folder = await outputFolder(directory);
  const hold = takeShot(folder, peers);
  const { page } = actor;
  await page.bringToFront();
  await visit(page, findUrl(room.id));
  await page.locator('.jd-photo img[src^="/api/avatars/"]').evaluate((img) => img.decode());
  await button(page, "开始看").waitFor();
  await click(page, "开始看");
  await checkFrame(page, peers);
  let id;
  const result = await recordFlow(page, folder, "swipe-round-4", async ({ focus }) => {
    id = await recordSender(actor, other, room, draft, hold);
    await recordReceiver(actor, other, room, draft.message, id, hold, focus);
  });
  await verifyFriend(actor, other, id);
  await verifyFriend(other, actor, id);
  console.info("手机录屏核对通过", result.file, result.seconds, result.frames);
}
