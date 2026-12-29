import { check, site } from "../../invitation-live-api.mjs";
import { protectedViews } from "./contact-audit.mjs";
import { recordFlow } from "../movie.mjs";
import { acceptOnce, copyInPage, jumpToContact, verifyFriend } from "../revision/application.mjs";
import { button, click, exclude, visit } from "../revision/sandbox.mjs";
import { send } from "../revision/event.mjs";
import {
  bar,
  center,
  contactPath,
  locked,
  position,
  prompt,
  readImage,
  receiverPosition,
  samePosition,
  section,
  visibleImage,
} from "./contact-proof.mjs";
import { apply, openRecipient, openSender } from "./contact-requests.mjs";
import { openLegacy, privateLegacy } from "./contact-settings.mjs";

function publicCode(person) {
  const image = person.codes.find((code) => code.shared);
  check(image, "没有可以用来验证好友授权的示意图片");
  return image;
}

async function enlarge(page, code) {
  await click(section(page), "放大" + code.title);
  const preview = prompt(page, code.title);
  const image = preview.locator("img");
  await image.evaluate((img) => img.decode());
  const { width, height } = page.viewportSize();
  for (const item of [preview.getByRole("heading"), button(preview, "关闭二维码"), image]) {
    const box = await item.boundingBox();
    check(
      box &&
        box.x >= 0 &&
        box.y >= 0 &&
        box.x + box.width <= width + 1 &&
        box.y + box.height <= height + 1,
      "放大图、标题或关闭键超出屏幕",
    );
  }
  const small = await section(page).locator(".qr-list img").first().boundingBox();
  const big = await image.boundingBox();
  check(big.width > small.width && big.height > small.height, "放大后的图片没有变大");
  check(
    (await image.getAttribute("src")) ===
      (await section(page).locator(".qr-list img").first().getAttribute("src")),
    "放大时换成了另一张图片",
  );
  return preview;
}

async function inspectFriend(viewer, owner, hold) {
  const { page } = viewer;
  const image = publicCode(owner);
  await jumpToContact(page, owner.contact);
  const preview = await enlarge(page, image);
  await hold(page, 1900, "zoom");
  await click(preview, "关闭二维码");
  await preview.waitFor({ state: "hidden" });
  await copyInPage(page, page, owner.contact);
  await hold(page, 1500, "copy");
}

async function loseFocus(reader, owner) {
  const { page } = reader;
  const image = publicCode(owner);
  const preview = await enlarge(page, image);
  // 无头 Chrome 的两个 context 可能同时保持焦点，显式派发失焦和恢复事件。
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await preview.waitFor({ state: "hidden" });
  await section(page).locator(".qr-locked").first().waitFor();
  exclude(await page.content(), owner.contact, "/contacts/images/", "ticket=");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await button(bar(page), "看联系方式").waitFor();
  await visibleImage(reader, owner, image);
}

async function friend(viewer, owner, event, id) {
  await viewer.page.bringToFront();
  await button(bar(viewer.page), "看联系方式").waitFor();
  const panel = await send(viewer, contactPath(owner, event));
  check(
    panel.state === "friend" &&
      panel.grant_id === id &&
      panel.viewer_id === viewer.id &&
      panel.peer_id === owner.id &&
      panel.items.some((row) => row.value === owner.contact),
    "解锁后的联系人授权或文字不符",
  );
  await verifyFriend(viewer, owner, id);
  return visibleImage(viewer, owner, publicCode(owner));
}

async function checkCurrentAddress(viewer, owner, scene, id) {
  const address = await friend(viewer, owner, scene.surface, id);
  await readImage(owner, address);
  const other = new URL(contactPath(owner, scene.surface ? undefined : scene.event), site);
  const original = new URL(address, site);
  other.pathname += "/images/" + publicCode(owner).kind;
  other.searchParams.set("ticket", original.searchParams.get("ticket"));
  await readImage(viewer, other.href);
  return address;
}

async function remove(actor, peer, id) {
  const { page } = actor;
  const footer = bar(page);
  await click(footer, "解除好友");
  const question = prompt(page, "解除和" + peer.name + "的好友？");
  check(
    (await question.innerText()).includes("对方已经存下来的收不回来"),
    "解除前未说明无法收回已保存内容",
  );
  await click(question, "不解除");
  await question.waitFor({ state: "hidden" });
  await verifyFriend(actor, peer, id);
  await click(footer, "解除好友");
  const [response] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.request().method() === "DELETE" &&
        response.url() === site + "/api/contacts/friends/" + id,
    ),
    click(question, "解除好友"),
  ]);
  check(response.ok(), "解除好友操作未成功");
  await button(footer, "想认识").waitFor();
}

async function relocked(reader, owner, event, address) {
  await reader.page.bringToFront();
  await button(bar(reader.page), "想认识").waitFor();
  await locked(reader, owner, "available", event);
  await readImage(reader, address);
  const inbox = await send(reader, "/api/contacts/inbox?peer_id=" + owner.id);
  exclude(inbox, owner.contact);
  check(!inbox.contacts.some((item) => item.user_id === owner.id), "解除后收件箱仍有原好友");
}

async function disconnect(scene, id) {
  const { actor, peer, surface, hold } = scene;
  const incoming = await checkCurrentAddress(peer, actor, scene, id);
  const outgoing = await checkCurrentAddress(actor, peer, scene, id);
  await readImage(actor, outgoing, publicCode(peer).bytes);
  await readImage(peer, incoming, publicCode(actor).bytes);
  const [first, second] = surface ? [peer, actor] : [actor, peer];
  await first.page.bringToFront();
  await remove(first, second, id);
  await relocked(peer, actor, surface, incoming);
  await relocked(actor, peer, surface, outgoing);
  await hold(actor.page, 0, "relocked");
}

async function beforeConsent(scene, baseline, focus) {
  const { actor, peer, event, surface, draft, hold } = scene;
  await hold(actor.page, 1800, "available");
  const id = await apply(actor, peer, event, draft, hold, !!surface);
  const pending = await position(actor.page);
  samePosition(baseline, pending);
  await openRecipient(actor, peer, surface, draft.message);
  await focus(peer.page);
  await hold(peer.page, 3000, "incoming");
  const received = await position(peer.page);
  return { id, received, pending };
}

// 两个窗口都监测到本人这次“同意”真正送出为止，再等待此前所有请求的正文核对。
async function acceptWithChecks(actor, peer, event, id, confirm) {
  const { page } = peer;
  let status;
  const boundary = (request) => {
    if (request.method() !== "PATCH" || request.url() !== site + "/api/contacts/requests/" + id)
      return;
    if (request.postDataJSON()?.decision === "accepted") status = Promise.allSettled([confirm()]);
  };
  page.on("request", boundary);
  try {
    await acceptOnce(actor, peer, event, id, bar(page));
    check(status, "未捕获本次本人同意的请求");
    const [audit] = await status;
    if (audit.status === "rejected") throw audit.reason;
  } finally {
    page.off("request", boundary);
  }
}

async function showUnlock(scene, baseline, focus, confirm) {
  const { actor, peer, event, surface, hold } = scene;
  const { id, received, pending } = await beforeConsent(scene, baseline, focus);
  await acceptWithChecks(actor, peer, event, id, confirm);
  await focus(actor.page);
  await friend(actor, peer, surface, id);
  const unlocked = await position(actor.page);
  samePosition(baseline, unlocked);
  await hold(actor.page, 3000, "friend");
  await inspectFriend(actor, peer, hold);
  return { id, received, before: baseline.boxes, pending: pending.boxes, after: unlocked.boxes };
}

async function profileExtras(scene, id) {
  const { actor, peer, hold } = scene;
  await privateLegacy(actor, peer);
  await loseFocus(actor, peer);
  await actor.page.reload({ waitUntil: "domcontentloaded" });
  await friend(actor, peer, undefined, id);
  await center(actor.page);
  await openLegacy(actor, peer, hold);
  await visit(peer.page, actor.path);
  await friend(peer, actor, undefined, id);
  await center(peer.page);
}

export async function exchange(scene) {
  const { actor, peer, surface } = scene;
  const readers = [
    [actor, peer, surface ? "活动发件" : "主页发件"],
    [peer, actor, surface ? "活动收件" : "主页收件"],
  ];
  return protectedViews(readers, (confirm) => walk(scene, confirm));
}

async function walk(scene, confirm) {
  const { actor, peer, surface, record, folder } = scene;
  await openSender(actor, peer, surface);
  const baseline = await position(actor.page);
  let result;
  if (record) {
    const movie = await recordFlow(actor.page, folder, "contact", async ({ focus }) => {
      result = await showUnlock(scene, baseline, focus, confirm);
    });
    console.info("主页申请录屏", movie.file, movie.seconds, movie.frames);
  } else result = await showUnlock(scene, baseline, (page) => page.bringToFront(), confirm);
  const { id, received, ...proof } = result;
  await friend(peer, actor, surface, id);
  proof.receiver = receiverPosition(received, await position(peer.page));
  await jumpToContact(peer.page, actor.contact);
  await copyInPage(peer.page, peer.page, actor.contact);
  await actor.page.bringToFront();
  if (!surface) await profileExtras(scene, id);
  await disconnect(scene, id);
  return proof;
}
