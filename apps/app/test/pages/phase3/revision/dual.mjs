import { check } from "../../invitation-live-api.mjs";
import { click, exclude, findUrl, fits, label, until, visit } from "./sandbox.mjs";
import { chooseGreeting, confirmTopics } from "./draft-probe.mjs";
import { pairRoom, send } from "./event.mjs";
import {
  acceptOnce,
  assertFriend,
  checkIncoming,
  composer,
  observeApplications,
  profile,
  readOnClick,
  replayDraft,
  requests,
  sendChecked,
  unsent,
  verifyReason,
} from "./application.mjs";

const menu = (page) => page.getByRole("dialog", { name: "筛选和设置" });
const face = (page) => page.locator(".jd-summary:visible").first();
const firstReason = "我给校园开放日画过导览路线，想请教室内定位的校准。";
const followUp = "还想聊聊走到拐角时怎么记录误差。";
const secondReason = "我在画校园导览图，能请教怎么把室内轨迹和路线对齐吗？";
const editor = (form) => form.getByRole("textbox", { name: "申请理由" });

export async function openDiscovery({ page }, event) {
  await page.bringToFront();
  await visit(page, findUrl(event.id));
  await page.locator(".jd-yes:enabled").waitFor();
  await face(page).waitFor();
  const coach = page.getByRole("button", { name: "开始看", exact: true });
  if (await coach.isVisible()) await coach.click();
  await fits(page);
}

export async function dragAcross(page, x, y, delta) {
  const touch = await page.context().newCDPSession(page);
  const fire = (type, points) =>
    touch.send("Input.dispatchTouchEvent", { type, touchPoints: points });
  try {
    await fire("touchStart", [{ x, y }]);
    for (let index = 1; index <= 9; index++) {
      await fire("touchMove", [{ x: x + (delta * index) / 9, y }]);
      await page.waitForTimeout(20);
    }
    await fire("touchEnd", []);
  } finally {
    await touch.detach();
  }
}

export async function swipe(page, sign) {
  const node = face(page);
  await page.locator(".jd-yes:enabled").waitFor();
  await node.scrollIntoViewIfNeeded();
  const box = await node.boundingBox();
  check(box?.width > 200, "人物卡片宽度不够");
  const { width, height } = page.viewportSize();
  const x = Math.min(box.x + box.width / 2, width / 2 + 45);
  const y = Math.min(box.y + box.height / 2, height - 180);
  const span = Math.min(165, box.width * 0.43);
  if (width === 390) return dragAcross(page, x, y, span * sign);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + span * sign, y, { steps: 12 });
  await page.mouse.up();
}

async function draw(person, event, other, privateMarker) {
  const { page } = person;
  await openDiscovery(person, event);
  const photo = face(page).locator('.jd-photo img[src^="/api/avatars/"]');
  await photo.evaluate((node) => node.decode());
  check((await photo.getAttribute("src"))?.includes("/api/avatars/"), "自选头像未随授权画像展示");
  const view = await face(page).innerText();
  check(view.includes(other.name), "刷卡页没有显示本场候选");
  exclude(view, person.contact, other.contact, privateMarker);
  const feed = await send(person, "/api/match/events/" + event.id + "/discover");
  exclude(feed, person.contact, other.contact, privateMarker);
  check(feed.items.filter((row) => row.kind === "person").length === 1, "人物范围没有限制在本场");
  await face(page).click();

  const detail = profile(page, other);
  await detail.waitFor();
  exclude(await detail.innerText(), person.contact, other.contact, privateMarker);
  await click(detail, "关闭");
}

async function undo(a, b, event) {
  const { page } = a;
  const tracker = observeApplications(page);
  const replay = await replayDraft(a, event, b);
  try {
    await swipe(page, -1);
    await click(page, "撤回上一张");
    await face(page).waitFor();
    await swipe(page, 1);
    const form = composer(page);
    await confirmTopics(form, replay, true);
    await editor(form).fill("临时写下的草稿，不发送。");
    await click(form, "关闭");
    await form.waitFor({ state: "hidden" });
    await page.locator(".jd-yes:enabled").waitFor();
    check((await face(page).innerText()).includes(b.name), "关闭后没有保留原卡片");
    await unsent(a, b, event, tracker);
  } finally {
    tracker.close();
    await replay.close();
  }
}

async function dispatch(a, b, event, reason, { tap, manual } = {}) {
  const { page } = a;
  const replay = await replayDraft(a, event, b);
  const tracker = observeApplications(page);
  try {
    if (tap) await click(page.locator(".jd-act"), "想认识");
    else await swipe(page, 1);
    const form = composer(page);
    if (manual) await chooseGreeting(form, replay);
    else await confirmTopics(form, replay, true);
    check(!(await editor(form).inputValue()), "起草失败后应留空让本人手写");
    check(await form.getByRole("button", { name: "发送申请" }).isDisabled(), "空申请不应能发送");
    await editor(form).fill(reason);
    await fits(page);
    return await sendChecked(a, b, event, reason, tracker, replay);
  } finally {
    tracker.close();
    await replay.close();
  }
}

async function drawer(person, event, tab) {
  const { page } = person;
  await page.bringToFront();
  // 已经发出请求的人会从本批移除，此时只有侧栏，不能等待下一张卡片出现。
  await visit(page, findUrl(event.id));
  await click(page, "筛选、设置和想认识我的人");
  const panel = menu(page);
  await panel.getByRole("button", { name: tab }).click();
  const row = panel.locator(".mail-compact[data-pending]").first();
  await row.waitFor();
  await fits(page);
  return row;
}

async function supplement(sender, receiver, event, id) {
  const outgoing = await drawer(sender, event, /我想认识的/);
  await click(outgoing, "补一句");
  await outgoing.getByRole("textbox", { name: "补充留言" }).fill(followUp);
  await click(outgoing, "发送补充");
  await readOnClick(sender.page, outgoing, "详情", receiver);
  const expected = firstReason + "\n" + followUp;
  await outgoing.locator(".mail-note").filter({ hasText: followUp }).waitFor();
  check(
    (await outgoing.locator(".mail-note").textContent()) === expected,
    "发件人看不到原话和补句",
  );
  check(!(await outgoing.getByRole("button", { name: "补一句" }).count()), "已补过仍能再补");
  await verifyReason(receiver, sender, id, expected, true);
}

async function deferThenRetract(a, b, event, capture) {
  const id = await dispatch(a, b, event, firstReason);
  await supplement(a, b, event, id);
  const incoming = await drawer(b, event, /想认识我的/);
  await readOnClick(b.page, incoming, "详情", a);
  const note = await incoming.locator(".mail-card .mail-note").textContent();
  check(note === firstReason + "\n" + followUp, "收件人看不到原话和补句");
  exclude(await incoming.innerText(), a.contact, b.contact);
  await capture?.(b.page, "received");
  await putAside(incoming);
  await capture?.(b.page, "deferred");
  check((await requests(a, event)).outgoing[0]?.id === id, "暂放被误算为完成");
  const outgoing = await drawer(a, event, /我想认识的/);
  await click(outgoing, "撤回");
  await capture?.(a.page, "withdraw");
  await click(outgoing, "确认撤回");
  await until(
    () => requests(b, event),
    (r) => r.incoming.length === 0,
    "发出后撤回，对方未消失",
  );
  await until(
    () => requests(a, event),
    (r) => r.outgoing.length === 0,
    "撤回后自己仍能看到",
  );
  await openDiscovery(a, event);
}

async function putAside(incoming) {
  await click(incoming, "先放着");
  await label(incoming, "已先放着").waitFor();
  const result = label(incoming, "已暂放，TA 不会收到提醒");
  await result.waitFor();
  check(
    await result.evaluate((node) => {
      const { top, left, width, height } = node.getBoundingClientRect();
      return [1, height / 2, height - 1].every((offset) =>
        node.contains(document.elementFromPoint(left + width / 2, top + offset)),
      );
    }),
    "暂放提示不在屏幕内",
  );
}

async function viewIncoming(receiver, sender, scope, reason) {
  const { page } = receiver;
  await click(scope, "完整画像");
  const detail = profile(page, sender);
  const note = detail.locator(".jj-received-note");
  await note.waitFor();
  check((await note.textContent()).endsWith(reason), "完整画像中缺少原申请理由");
  exclude(await detail.innerText(), sender.contact, receiver.contact);
  await detail.getByRole("button", { name: "同意", exact: true }).waitFor();
  await click(detail, "关闭");
  await detail.waitFor({ state: "hidden" });
}

async function consent(a, b, event) {
  const id = await dispatch(a, b, event, secondReason, { tap: true });
  await openDiscovery(b, event);
  await checkIncoming(b.page, a, secondReason);
  await swipe(b.page, -1);
  await click(b.page, "撤回上一张");
  await checkIncoming(b.page, a, secondReason);
  check((await requests(a, event)).outgoing[0]?.id === id, "跳过来件错误地改变了对方的申请");
  const controls = b.page.locator(".jd-arrival-actions");
  await viewIncoming(b, a, controls, secondReason);
  await acceptOnce(a, b, event, id, controls);
  await assertFriend(a, b, event, id);
  await assertFriend(b, a, event, id);
}

export async function captureDrawer(host, seeker, guest, capture) {
  const event = await pairRoom(host, seeker, guest);
  await openDiscovery(seeker, event);
  await deferThenRetract(seeker, guest, event, capture);
}

export async function acceptInDrawer(host, seeker, guest) {
  const event = await pairRoom(host, seeker, guest, "recommendation_only");
  await openDiscovery(seeker, event);
  const id = await dispatch(seeker, guest, event, firstReason, { manual: true });
  const incoming = await drawer(guest, event, /想认识我的/);
  await label(incoming, firstReason).waitFor();
  await readOnClick(guest.page, incoming, "详情", seeker);
  const reason = label(incoming.locator(".mail-card"), firstReason);
  await reason.waitFor();
  const visible = await reason.evaluate((node) => {
    const { left, top, width, height } = node.getBoundingClientRect();
    return node.contains(document.elementFromPoint(left + width / 2, top + height / 2));
  });
  check(visible, "展开来信后申请理由仍在屏幕外");
  await menu(guest.page).getByRole("link", { name: "在收件箱里查看" }).click();
  const row = guest.page.locator(".mail-card[data-pending]").filter({ hasText: seeker.name });
  await label(row, firstReason).waitFor();
  await viewIncoming(guest, seeker, row, firstReason);
  await acceptOnce(seeker, guest, event, id, row);
  await assertFriend(seeker, guest, event, id);
  await assertFriend(guest, seeker, event, id);
}

export async function dual(host, person, helper, marker, progress) {
  const event = await pairRoom(host, person, helper);
  progress("互补卡片与同场详情");
  await draw(person, event, helper, marker);
  progress("左滑撤回后右滑取消，未发送申请");
  await undo(person, helper, event);
  progress("起草失败后手写发送、补一句、先放着和撤回");
  await deferThenRetract(person, helper, event);
  progress("点想认识重发，对方刷卡看到原理由，点一次同意，双方各自查看并复制");
  await consent(person, helper, event);
}
