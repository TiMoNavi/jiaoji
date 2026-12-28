import { setTimeout as pause } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { send } from "./registration-client.mjs";
import { section, verify } from "./onsite-client.mjs";
import {
  dailyLimit,
  invitation,
  manualAfterFailure,
  original,
  rejectDraft,
  requests,
} from "./discovery-application.mjs";
import {
  absent,
  checkOffer,
  checkPersonCard,
  discover,
  privateData,
  proof,
  respond,
  root,
  shown,
  teammates,
} from "./discovery-checks.mjs";

const inbox = "/api/contacts/inbox";
const exposure = "/api/match/exposure";

export async function rejectOld(room, card) {
  await send(room.seeker, requests, "POST", 403, invitation(room, card));
  await rejectDraft(room, card);
}

async function preferences(helper, quiet, max_intros_today) {
  const input = { quiet, max_intros_today };
  const next = await send(helper, exposure, "PUT", 200, input);
  verify(isDeepStrictEqual(next, { ...input, time_zone: "UTC" }), "本人免打扰或上限未保存");
  verify(isDeepStrictEqual(await send(helper, exposure), next), "本人重新打开时设置不一致");
}

export async function limits(room) {
  const { helper } = room;
  await send(helper, exposure, "PUT", 422, { quiet: false, max_intros_today: 13 });
  await preferences(helper, true, null);
  await absent(room);
  await absent(room, teammates(room));
  await preferences(helper, false, 0);
  await absent(room);
  await absent(room, teammates(room));
  await preferences(helper, false, null);
  await shown(room, discover(room));
}

async function invite(room, card) {
  const input = invitation(room, card);
  const grant = await send(room.seeker, requests, "POST", 201, input);
  const repeated = await send(room.seeker, requests, "POST", 200, input);
  verify(repeated.already_sent && repeated.id === grant.id, "推荐介绍重试时重复投递");
  const replay = await send(room.seeker, requests, "POST", 200, { ...input, message: "" });
  verify(isDeepStrictEqual(replay, repeated), "重放同一请求号时没有取回已有回执");
  const sent = await send(room.seeker, inbox);
  verify(grant.status === "pending" && sent.contacts.length === 0, "收到同意前请求状态不符");
  const { outgoing } = sent;
  const own = outgoing.filter((row) => row.id === grant.id);
  verify(
    own.length === 1 &&
      own[0].event_id === room.id &&
      own[0].targetId === card.id &&
      own[0].message === original &&
      own[0].supplemented === false &&
      own[0].recommendation_id === card.recommendation_id,
    "本人发出的介绍未关联本场推荐号",
  );
  return grant.id;
}

async function pending(room, expected) {
  const { incoming, pending_limit } = await send(room.helper, inbox);
  verify(pending_limit === 20, "收件箱没有显示统一的 20 条积压上限");
  const current = incoming.filter((row) => row.status === "pending");
  verify(
    current.length === expected && current.every((row) => row.event_id === room.id),
    "积压数量与本场收件箱不一致",
  );
  verify(
    current.every((row) => !("recommendation_id" in row)),
    "向收件人透露了推荐编号",
  );
  return current;
}

async function addChannel(actor, value, audience = "connected") {
  await send(actor, "/api/me/contacts", "POST", 201, {
    kind: "wechat_id",
    value,
    label: "",
    audience,
  });
}

async function indexes(room, id, otherCount) {
  const path = requests + "?event_id=" + room.id;
  const sent = await send(room.seeker, path);
  const received = await send(room.helper, path);
  const scope = { id, event_id: room.id, status: "pending" };
  const outgoing = id ? [{ ...scope, targetId: room.helper.id }] : [];
  const incoming = id ? [{ ...scope, requesterId: room.seeker.id }] : [];
  verify(isDeepStrictEqual(sent, { incoming: [], outgoing }), "刷卡入口读取了多余的发信资料");
  verify(received.incoming.length === otherCount + incoming.length, "刷卡入口来件数不符");
  const ours = received.incoming.filter((row) => row.requesterId === room.seeker.id);
  verify(
    isDeepStrictEqual({ ...received, incoming: ours }, { incoming, outgoing: [] }),
    "刷卡入口读取了多余的收信资料",
  );
  privateData(received);
  return ours[0]?.id;
}

function incomingPath(room, id) {
  return "/api/match/people/" + room.seeker.id + "?event_id=" + room.id + "&grant_id=" + id;
}

async function senderCard(room, id, card) {
  // 收件人已被移出后重新入场，上一份入场记录的需要不能继续产生互补理由。
  const needs = await send(room.helper, root(room) + "/needs");
  verify(needs.items.length === 0, "重新入场后仍在使用上次的需要");
  const path = incomingPath(room, id);
  const detail = await send(room.helper, path);
  checkPersonCard(detail, [proof.need]);
  checkOffer(detail, proof.mine);
  const { brief } = detail;
  verify(brief.id === room.seeker.id, "来件没有绑定本次发件人");
  verify(
    brief.reason === "TA想认识你，资料里提到「" + proof.mine + "」" && brief.reason.length <= 30,
    "收件人没有当前需要时，来件只能引用发件人的公开供给",
  );
  verify(
    !("recommendation_id" in brief) && !JSON.stringify(detail).includes(card.recommendation_id),
    "来件泄露了发件人的推荐编号",
  );
  await send(room.helper, path + "&recommendation_id=" + card.recommendation_id, "GET", 400);
  await send(room.seeker, path, "GET", 404);
}

async function noExchange(room) {
  const sent = await send(room.seeker, inbox);
  const received = await send(room.helper, inbox);
  for (const data of [sent, received]) {
    verify(
      !data.contacts.length &&
        ![proof.contact, proof.senderContact, proof.ownerContact].some((value) =>
          JSON.stringify(data).includes(value),
        ),
      "同意前有一方获得了对方的联系方式",
    );
  }
  return sent.outgoing;
}

async function defer(room, id) {
  const initial = await noExchange(room);
  const result = await send(room.helper, requests + "/" + id, "PATCH", 200, { action: "defer" });
  verify(result.id === id && result.status === "pending", "先放着被当成了同意或拒绝");
  verify(isDeepStrictEqual(initial, await noExchange(room)), "先放着向发件人透露了处理进展");
}

async function append(room, id, expected) {
  const path = requests + "/" + id;
  const message = "想了解你在巷口调试室内定位的经验";
  await send(room.helper, path, "PATCH", 404, { action: "append", message });
  await send(room.seeker, path, "PATCH", 404, { decision: "accepted" });
  await send(room.seeker, path, "PATCH", 200, { action: "append", message });
  await send(room.seeker, path, "PATCH", 409, { action: "append", message: "试着补第二次" });
  const items = await pending(room, expected);
  const sender = await send(room.seeker, inbox);
  for (const rows of [items, sender.outgoing]) {
    const row = rows.find((item) => item.id === id);
    verify(
      row?.message === original + "\n" + message && row.supplemented === true,
      "补一句没有保留原文、重复写入或漏记补充状态",
    );
  }
}

async function notices(room, actor, kind) {
  const { items } = await send(actor, room.path + "/notifications?limit=50");
  return items.filter((item) => item.kind === kind);
}

async function delivered(room) {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (attempt) await pause(350);
    const items = await notices(room, room.helper, "introduction");
    if (items.length === 1) return;
  }
  verify(false, "等待发送申请后的来信通知超时");
}

async function retract(room, withNotices) {
  const card = await shown(room, discover(room));
  await section("核对独立起草权限及手写退路", () => manualAfterFailure(room, card));
  const id = await invite(room, card);
  await indexes(room, id, 0);
  const [arrived] = await pending(room, 1);
  verify(
    arrived.id === id && arrived.message === original && arrived.supplemented === false,
    "手写理由没有原样送达或被标为已补充",
  );
  await senderCard(room, id, card);
  if (withNotices) await delivered(room);
  await defer(room, id);
  await append(room, id, 1);
  await indexes(room, id, 0);
  if (withNotices) {
    const replies = await notices(room, room.seeker, "introduction_result");
    verify(!replies.length, "先放着不应产生回应通知");
  }
  const receipt = await send(room.seeker, requests + "/" + id, "PATCH", 200, {
    action: "withdraw",
  });
  verify(receipt.id === id && receipt.status === "revoked", "发件人未能撤回申请");
  await indexes(room, undefined, 0);
  const incoming = await send(room.helper, inbox);
  verify(!incoming.incoming.length, "撤回后收件人仍能看到申请");
  await send(room.helper, incomingPath(room, id), "GET", 404);
  if (withNotices) {
    const remaining = await notices(room, room.helper, "introduction");
    verify(!remaining.length, "撤回后来件通知仍在");
  }
}

async function reverse(room, id) {
  const receipt = await send(room.helper, requests, "POST", 200, {
    event_id: room.id,
    target_id: room.seeker.id,
    request_id: randomUUID(),
    message: "正好也想请教你怎样绘图",
  });
  verify(
    isDeepStrictEqual(receipt, { id, status: "incoming", already_sent: true }),
    "已有来信时未返回原申请，或又生成了一条申请",
  );
  await indexes(room, id, room.writers.length);
  const received = await send(room.helper, inbox + "?peer_id=" + room.seeker.id);
  verify(
    received.incoming.length === 1 && received.incoming[0].message === original,
    "来信与刷卡申请没有指向原理由",
  );
  await noExchange(room);
}

async function exchanged(actor, peer, id, permitted) {
  const data = await send(actor, inbox + "?peer_id=" + peer.id);
  const [match] = data.contacts;
  verify(
    data.contacts.length === 1 &&
      match.grant_id === id &&
      match.user_id === peer.id &&
      match.channels.length === 1 &&
      match.channels[0].value === permitted &&
      !JSON.stringify(data).includes(proof.ownerContact),
    "同意后交换的渠道与本人设置不符",
  );
  return data;
}

async function confirm(room, id, card) {
  const incoming = await indexes(room, id, room.writers.length);
  const receipt = await send(room.helper, requests + "/" + incoming, "PATCH", 200, {
    decision: "accepted",
  });
  verify(receipt.id === id && receipt.status === "accepted", "单次同意没有完成好友申请");
  await pending(room, room.writers.length);
  await indexes(room, undefined, room.writers.length);
  const path = requests + "?event_id=" + room.id + "&include_friends=1";
  for (const [actor, peer] of [
    [room.helper, room.seeker],
    [room.seeker, room.helper],
  ]) {
    const list = await send(actor, path);
    verify(isDeepStrictEqual(list.connected, [peer.id]), "好友没有从刷卡申请中区分出来");
    privateData(list);
  }
  const sent = await exchanged(room.seeker, room.helper, id, proof.contact);
  const received = await exchanged(room.helper, room.seeker, id, proof.senderContact);
  verify(
    received.incoming.length === 1 && received.incoming[0].id === id,
    "限定对方后仍有其他来信",
  );
  verify(
    sent.outgoing.some(
      (row) =>
        row.id === id &&
        row.status === "accepted" &&
        row.recommendation_id === card.recommendation_id,
    ),
    "同意后丢失了推荐来源",
  );
  await shown(room, discover(room));
}

async function mailboxes(room) {
  const sent = await send(room.seeker, inbox);
  const received = await send(room.helper, inbox);
  const index = await send(room.helper, requests + "?event_id=" + room.id);
  return { sent, received, index };
}

async function sendAndWithdraw(room, message, before) {
  const input = { ...invitation(room), message };
  const grant = await send(room.seeker, requests, "POST", 201, input);
  verify(grant.id && grant.status === "pending" && grant.already_sent === false, "附言未新建申请");
  const [letter] = await pending(room, 1);
  verify(
    letter.id === grant.id &&
      letter.requesterId === room.seeker.id &&
      letter.targetId === room.helper.id &&
      letter.message === message,
    "收到的申请与本次发件人、收件人或新留言不符",
  );
  const receipt = await send(room.seeker, requests + "/" + grant.id, "PATCH", 200, {
    action: "withdraw",
  });
  verify(receipt.id === grant.id && receipt.status === "revoked", "附言申请撤回失败");
  verify(isDeepStrictEqual(await mailboxes(room), before), "撤回后仍有来信或影响了原有申请");
  return grant.id;
}

async function resendLimit({ id, writers }) {
  // 两名已经入场的写信人此前只给乔岚发过请求，保留这些来信以验证限额按对象隔离。
  const [seeker, helper] = writers;
  const room = { id, seeker, helper };
  const before = await mailboxes(room);
  verify(!before.received.incoming.length && !before.index.incoming.length, "检查前已有其他来信");
  const first = await sendAndWithdraw(room, "想交流场馆路线的标记方法", before);
  const second = await sendAndWithdraw(room, "可以一起核对拐角的路标吗？", before);
  verify(first !== second, "换留言重发未生成独立申请");
  const input = { ...invitation(room), message: "还想请教楼层标识的画法" };
  const result = await send(seeker, requests, "POST", 429, input);
  verify(
    result.error?.code === "resend_limit_reached" && !result.id,
    "未按撤回重发限额拒绝第三次申请",
  );
  verify(isDeepStrictEqual(await mailboxes(room), before), "超限后仍有来信或影响了原有申请");
}

export async function connections(room, withNotices) {
  await addChannel(room.helper, proof.contact);
  await addChannel(room.seeker, proof.senderContact);
  await addChannel(room.helper, proof.ownerContact, "owner");
  await section("先放着、补一句和发出后撤回", () => retract(room, withNotices));
  for (const [index, other] of room.writers.entries()) {
    await send(other, requests, "POST", 201, invitation(room));
    if (index === 4) {
      await pending(room, 5);
      await shown(room, discover(room));
    }
  }
  await pending(room, 19);
  const card = await shown(room, discover(room));
  await respond(room, card, "interested");
  const id = await invite(room, card);
  await pending(room, 20);
  await absent(room);
  await section("刷卡遇到已来信的人时取回原申请", () => reverse(room, id));
  await defer(room, id);
  await append(room, id, 20);
  await absent(room);
  await absent(room, teammates(room));
  await section("同意后双方按设置交换联系方式", () => confirm(room, id, card));
  await section("同场撤回后换留言只可重发一次", () => resendLimit(room));
  await section("按日计入有理由的申请，补充和重试不计次，撤回不恢复", () => dailyLimit(room));
}
