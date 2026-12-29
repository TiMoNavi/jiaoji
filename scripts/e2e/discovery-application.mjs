import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { send } from "./registration-client.mjs";
import { verify } from "./onsite-client.mjs";
import { privateData, proof } from "./discovery-checks.mjs";

const drafts = "/api/conversations/drafts/application";
const inbox = "/api/contacts/inbox";
export const requests = "/api/contacts/requests";
export const original = "我在做展馆导览，想交流定位精度的测试方法";

function source(room, card) {
  return {
    event_id: room.id,
    target_id: room.helper.id,
    recommendation_id: card.recommendation_id,
  };
}

export function invitation(room, card) {
  const target = card ? source(room, card) : { event_id: room.id, target_id: room.helper.id };
  return { ...target, request_id: randomUUID(), message: original };
}

async function rejected(actor, body, status, code) {
  const reply = await send(actor, drafts, "POST", status, body);
  verify(reply.error?.code === code && !reply.message, "起草失败时仍返回了申请或错误类型不符");
  privateData(reply);
  const text = JSON.stringify(reply);
  verify(!text.includes(proof.help) && !text.includes(proof.mine), "错误回包带出了双方原话");
  return reply.error.message;
}

export async function rejectDraft(room, card) {
  await rejected(room.seeker, source(room, card), 409, "conflict");
}

async function selectTopic(seeker, input) {
  const result = await send(seeker, drafts + "/topics", "POST", 200, input);
  const { items, automatic, revision } = result;
  const chosen = items.find((row) => row.id === automatic);
  verify(
    chosen?.need_by === "mine" && chosen.mine === proof.need && chosen.theirs === proof.help,
    "没有按本人这场需要与对方公开经历自动选话题",
  );
  verify(
    revision && items.length === 2 && items.some((row) => !row.need_by && row.id !== automatic),
    "没有给出版本与打招呼选项，或夹带了其他话题",
  );
  // 本人的这条公开需要只应出现在选中项的原话和标题里。
  const visible = { ...chosen, mine: "", label: chosen.label.replace(proof.need, "") };
  privateData({ ...result, items: items.map((row) => (row === chosen ? visible : row)) });
  return { ...input, topic: chosen.id, revision };
}

async function expectManualFallback(seeker, input) {
  const message = await rejected(seeker, { ...input, variant: 1 }, 503, "unavailable");
  verify(
    message.includes("暂未开通起草") && message.includes("自己写"),
    "模型未配置时缺少手写提示",
  );
}

function profileSource({ event_id, target_id }) {
  return { event_id, target_id, origin: "profile" };
}

async function unavailableDraft(seeker, input) {
  const selected = await selectTopic(seeker, input);
  const profile = await selectTopic(seeker, profileSource(input));
  await rejected(seeker, { ...profile, revision: selected.revision }, 409, "conflict");
  // 仅旧版推荐入口可以沿用自动匹配。主页即使有匹配，也需传选中项与版本。
  await rejected(seeker, profileSource(input), 409, "conflict");
  for (const request of [input, selected, profile]) await expectManualFallback(seeker, request);
}

export async function requireTopic(room, card) {
  const recommendation = source(room, card);
  for (const input of [recommendation, profileSource(recommendation)]) {
    const topics = await send(room.seeker, drafts + "/topics", "POST", 200, input);
    privateData(topics);
    const { automatic, revision, items } = topics;
    verify(
      automatic === null && items.length === 1 && !items[0].need_by && items[0].id && revision,
      "停用唯一需要后仍自动选择话题，或没有打招呼选项",
    );
    const reason = await rejected(room.seeker, input, 409, "conflict");
    verify(reason.includes("没有这个话题"), "没选话题时没有在起草前拦下");
    await expectManualFallback(room.seeker, { ...input, topic: items[0].id, revision });
  }
}

export async function manualAfterFailure(room, card) {
  const { seeker, helper, writers } = room;
  const input = source(room, card);
  const before = await send(seeker, inbox);
  await rejected(seeker, { ...input, message: original }, 422, "validation_failed");
  await rejected(seeker, { ...input, target_id: seeker.id }, 403, "forbidden");
  await rejected(seeker, { ...input, target_id: writers[0].id }, 409, "conflict");
  await rejected(writers[0], input, 409, "conflict");
  await rejected(seeker, { ...input, event_id: room.other.id }, 409, "conflict");
  await unavailableDraft(seeker, input);
  const blank = await send(seeker, requests, "POST", 422, {
    ...invitation(room, card),
    message: " ",
  });
  verify(blank.error?.code === "validation_failed", "空白理由不应创建申请");
  verify(isDeepStrictEqual(before, await send(seeker, inbox)), "未点发送时改变了发件箱");
  verify(!(await send(helper, inbox)).incoming.length, "起草或空白理由产生来件");
}

export async function dailyLimit(room) {
  // 这位写信人已向乔岚申请一次，再向另外 18 人申请。发给林绘的第 20 次撤回后仍计入总数。
  const seeker = room.writers.at(-1);
  const recipients = room.writers.slice(0, -1);
  const body = (helper) => invitation({ id: room.id, helper });
  for (const [index, helper] of recipients.entries()) {
    const input = body(helper);
    const sent = await send(seeker, requests, "POST", 201, input);
    if (index === 0) {
      await send(seeker, requests, "POST", 200, input);
      await send(seeker, requests + "/" + sent.id, "PATCH", 200, {
        action: "append",
        message: "想请教路线标注的方法",
      });
    }
  }
  const input = body(room.seeker);
  const grant = await send(seeker, requests, "POST", 201, input);
  const repeat = await send(seeker, requests, "POST", 200, input);
  verify(repeat.already_sent && repeat.id === grant.id, "达到日限额后不能重取原回执");
  const path = requests + "/" + grant.id;
  await send(seeker, path, "PATCH", 200, { action: "append", message: "我在一楼展厅" });
  await send(seeker, path, "PATCH", 200, { action: "withdraw" });
  const result = await send(seeker, requests, "POST", 429, body(room.seeker));
  verify(result.error?.code === "rate_limited", "撤回后重发绕过每日 20 次上限");
  const data = await send(room.seeker, inbox + "?peer_id=" + seeker.id);
  verify(!data.incoming.length, "撤回或超限后收件人仍能看到申请");
}
