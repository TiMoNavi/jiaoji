import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { changeAudience, contactRoom, removePicture, republish } from "./contact-fixture.mjs";
import {
  checkBinding,
  contactPath,
  deniedImage,
  deniedPictures,
  maskedProfile,
  noPrivateData,
  readContacts,
} from "./contact-views.mjs";
import { section, verify } from "./onsite-client.mjs";
import { changeMember, join, send } from "./registration-client.mjs";

const requests = "/api/contacts/requests";
const friends = "/api/contacts/friends/";
const available = { state: "available" };

async function submit(sender, recipient, inEvent) {
  const panel = await send(sender, contactPath(recipient, inEvent));
  verify(
    panel.state === "available" &&
      panel.peer_id === recipient.id &&
      panel.event_id === recipient.eventId,
    "申请入口没有指向当前本人和活动",
  );
  const result = await send(sender, requests, "POST", 201, {
    request_id: randomUUID(),
    target_id: panel.peer_id,
    event_id: panel.event_id,
    message: "我想和你聊聊纸灯骨架的折法",
  });
  verify(result.id && result.status === "pending" && !result.already_sent, "没有产生新申请");
  return result.id;
}

async function mailbox(viewer, owner) {
  const result = await send(viewer, "/api/contacts/inbox?peer_id=" + owner.id);
  noPrivateData(owner, result);
  verify(!result.contacts.length, "同意前或解除后收件箱仍提供独立联系");
  return result;
}

async function skipped({ observer, recipient }) {
  const grantId = await submit(observer, recipient, false);
  const path = requests + "/" + grantId;
  const sent = { state: "outgoing", grantId };
  const before = await mailbox(observer, recipient);
  verify(before.outgoing[0]?.status === "pending", "申请未在发件箱等待同意");
  await readContacts(observer, recipient, sent);
  await send(recipient, path, "PATCH", 200, { decision: "ignored" });
  await readContacts(observer, recipient, sent);
  verify(isDeepStrictEqual(before, await mailbox(observer, recipient)), "发件箱透露了跳过");
  const input = { action: "append", message: "我正在试折四角灯" };
  const result = await send(observer, path, "PATCH", 200, input);
  verify(result.status === "pending", "补一句时泄露了跳过状态");
  await readContacts(observer, recipient, { ...sent, supplemented: true });
  await send(observer, path, "PATCH", 409, input);
  await send(observer, path, "PATCH", 200, { action: "withdraw" });
  await readContacts(observer, recipient, available);
}

async function beforeJoining(room, guest) {
  const { observer, recipient, sender } = room;
  await readContacts(guest, recipient, { state: "guest" });
  await readContacts(observer, recipient, { state: "different" });
  await maskedProfile(guest, recipient);
  await maskedProfile(observer, recipient);
  await send(observer, contactPath(recipient, true), "GET", 404);
  const own = await readContacts(recipient, recipient, { state: "self" });
  for (const picture of own) await deniedImage({ ...picture, viewer: sender });
  await join(room, observer, "active");
  await skipped(room);
}

async function lockedPair({ sender, recipient }) {
  for (const [viewer, owner] of [
    [sender, recipient],
    [recipient, sender],
  ]) {
    await readContacts(viewer, owner, available);
    await maskedProfile(viewer, owner, true);
    const box = await mailbox(viewer, owner);
    verify(!box.incoming.length && !box.outgoing.length, "解除后仍保留原申请");
  }
}

async function connect(room, inEvent) {
  const { sender, recipient } = room;
  const grantId = await submit(sender, recipient, inEvent);
  const outgoing = { state: "outgoing", grantId };
  const incoming = { state: "incoming", grantId };
  await readContacts(sender, recipient, outgoing);
  await readContacts(recipient, sender, incoming);
  const path = requests + "/" + grantId;
  const input = { action: "append", message: "也想了解防风的折法" };
  await send(sender, path, "PATCH", 200, input);
  await readContacts(sender, recipient, { ...outgoing, supplemented: true });
  await readContacts(recipient, sender, { ...incoming, supplemented: true });
  await maskedProfile(sender, recipient, true);
  const box = await mailbox(recipient, sender);
  verify(box.incoming[0]?.message.endsWith("\n" + input.message), "补充的内容没有送达");
  const receipt = await send(recipient, path, "PATCH", 200, { decision: "accepted" });
  verify(receipt.id === grantId && receipt.status === "accepted", "未能同意原申请");
  return { state: "friend", grantId };
}

async function toggleOne(room, item, friend) {
  const { recipient, sender, observer } = room;
  const before = await readContacts(sender, recipient, friend);
  await changeAudience(recipient, item, "event", sender);
  const shared = await readContacts(observer, recipient, available);
  verify(shared.length === 2, "向同场放开一项时，两入口未各自仅提供这张图片");
  for (const picture of shared) await deniedImage({ ...picture, viewer: sender });
  await changeMember(room, observer, "remove");
  await readContacts(observer, recipient, { state: "different" });
  await deniedPictures(shared);
  await changeMember(room, observer, "approve");
  await deniedPictures(shared);
  const current = await readContacts(observer, recipient, available);
  await changeAudience(recipient, item, "owner", sender);
  await deniedPictures(current);
  await readContacts(sender, recipient, friend);
  await readContacts(observer, recipient, available);
  await changeAudience(recipient, item, "connected", sender);
  await deniedPictures(before.filter((picture) => picture.item.kind === item.kind));
  await readContacts(observer, recipient, available);
}

async function upgrade(room, friend, guest) {
  const { recipient, sender, observer } = room;
  const legacy = recipient.codes.find((item) => item.legacy);
  // 先成为好友，依旧不应收到旧版仅本人保存的那一项。
  await readContacts(sender, recipient, friend);
  await changeAudience(recipient, legacy, "connected", sender);
  const open = await readContacts(sender, recipient, friend);
  const original = open.find((picture) => picture.item.kind === legacy.kind);
  await checkBinding(original, guest, observer);
  await toggleOne(room, legacy, friend);
  for (const item of recipient.codes.filter((row) => row !== legacy)) {
    await toggleOne(room, item, friend);
    const current = await readContacts(sender, recipient, friend);
    await removePicture(recipient, item);
    await deniedPictures(current.filter((picture) => picture.item.kind === item.kind));
    await readContacts(sender, recipient, friend);
  }
}

async function checkPublication({ sender, recipient }, friend) {
  const previous = await readContacts(sender, recipient, friend);
  await republish(recipient, async () => {
    await send(sender, contactPath(recipient, false), "GET", 404);
    await send(sender, contactPath(recipient, true), "GET", 404);
    await deniedPictures(previous);
  });
  await deniedPictures(previous);
}

async function disconnect(room, actor, friend) {
  const { sender, recipient, observer } = room;
  const path = friends + friend.grantId;
  await send(observer, path, "DELETE", 404);
  const outgoing = await readContacts(sender, recipient, friend);
  const incoming = await readContacts(recipient, sender, friend);
  const previous = [...outgoing, ...incoming];
  await send(actor, path, "DELETE", 204);
  await deniedPictures(previous);
  await lockedPair(room);
  return previous;
}

export async function runProfileContacts({ register, guest, step }) {
  const room = await section("纸灯交流的虚构账号和示意图", () => contactRoom(register));
  await section("访客、不同场和跳过后补一句", () => beforeJoining(room, guest));
  await section("个人与活动入口同意前保护双方", () => lockedPair(room));
  step("同意前个人主页和活动画像只给联系方式种类，跳过后仍显示已申请，可补一句");
  const first = await section("个人主页申请", () => connect(room, false));
  await section("旧图本人放开和逐项改受众", () => upgrade(room, first, guest));
  await section("撤回和重新发布", () => checkPublication(room, first));
  const old = await section("申请人解除", () => disconnect(room, room.sender, first));
  step("旧图需本人主动放开，逐项核对 " + room.sender.kinds.length + " 种图片、受众、发布版与缓存");
  const again = await section("活动完整画像申请", () => connect(room, true));
  verify(first.grantId !== again.grantId, "重新同意沿用了旧授权");
  await section("重新同意后原图片地址仍失效", () => deniedPictures(old));
  await section("收件人解除", () => disconnect(room, room.recipient, again));
  step("任一方解除后两个入口双向收起联系方式，重新成为好友也不能复用旧图片地址");
  return room.sender.kinds;
}
