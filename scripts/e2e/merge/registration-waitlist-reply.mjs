import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { draft, join, member, publish, send } from "../registration-client.mjs";
import { configure, mine, submit } from "../registration-forms.mjs";
import { checkInbox, receipts, retryWithoutDuplicates, silent } from "./registration-notices.mjs";
import { stage, verify } from "./registration-runtime.mjs";
import { initialLine, promotedLine, queueSnapshot } from "./registration-waitlist.mjs";

const question = {
  id: "shape",
  kind: "short_text",
  label: "准备折什么形状",
  active: true,
  required: true,
};

function reply(value) {
  return {
    version: 1,
    submission_id: randomUUID(),
    answers: [{ question_id: question.id, value }],
  };
}

async function counts(event, active) {
  const view = await send(event.host, event.path);
  verify(
    view.info.capacity === 1 &&
      Date.parse(view.info.starts_at) > Date.now() &&
      view.member_count === active &&
      view.pending_count === 0 &&
      view.waitlisted_count === 2 - active,
    "开场前的一席报名或候补人数不符",
  );
}

async function prepare(runtime, { host, people }) {
  const [leaving, first, second] = people.slice(-3);
  const plan = await draft(host, "候补补交报名题", "open", { durationHours: 48 });
  await send(host, plan.path, "PATCH", 200, { capacity: 1 });
  const event = await publish(plan);
  await join(event, leaving, "active");
  await join(event, first, "waitlisted");
  await join(event, second, "waitlisted");
  const before = await queueSnapshot(runtime, event);
  const waiting = initialLine(event, before, [leaving, first, second], leaving);
  verify(waiting[0].user_id === first.id, "两位候补的入队顺序不符");
  await configure(event, 0, [question]);
  for (const person of [first, second]) {
    const view = await mine(event, person);
    verify(view.form?.version === 1 && view.complete === false, "候补未被要求补答新题");
  }
  await send(leaving, event.path + "/leave", "POST", 204);
  const vacant = await queueSnapshot(runtime, event);
  const left = { event_id: event.id, user_id: leaving.id, state: "left" };
  verify(
    vacant.rows.length === 3 &&
      vacant.rows.some((row) => row.user_id === leaving.id && row.state === "left") &&
      isDeepStrictEqual(
        vacant.rows.filter((row) => row.state === "waitlisted"),
        waiting,
      ) &&
      isDeepStrictEqual(vacant.changes, [...before.changes, left]),
    "有人退出后，未补答的两人没有留在原候补位置",
  );
  await counts(event, 0);
  await silent(runtime, event);
  return { event, leaving, first, second, before, vacant };
}

async function saveDraft(runtime, { event, first, vacant }, { version, answers }) {
  // 所有必答项都已填好，仍须区分保存草稿和正式提交。
  const path = event.path + "/roster/form/mine/draft";
  const saved = await send(first, path, "PUT", 200, { version, answers }, event.code);
  const view = await mine(event, first);
  verify(
    saved.status === "draft" &&
      view.complete === false &&
      view.sheet?.status === "draft" &&
      isDeepStrictEqual(view.sheet.answers, answers),
    "未读回完整草稿，或草稿被当作正式答卷",
  );
  verify(isDeepStrictEqual(await queueSnapshot(runtime, event), vacant), "保存草稿改变了候补");
  await counts(event, 0);
  await silent(runtime, event);
}

async function submitReply(event, person, input) {
  const result = await submit(event, person, input);
  const view = await mine(event, person);
  verify(
    result.replayed === false &&
      view.complete === true &&
      view.sheet?.status === "submitted" &&
      isDeepStrictEqual(view.sheet.answers, input.answers),
    "首次补答没有保存本人完整答卷",
  );
}

// 只比对这次提交与递补的行版本。发件箱行会被投递进程再次更新。
async function promotionTransaction({ admin }, event, first, input) {
  const [row] = await admin`
    select a.xmin::text as answer, m.xmin::text as admission
    from roster.registration_answers a join signup.event_members m using (event_id, user_id)
    where a.event_id=${event.id} and a.user_id=${first.id} and a.version=${input.version}
      and a.submission_id=${input.submission_id} and m.state='active'`;
  verify(row?.answer && row.answer === row.admission, "补答与递补未在同一事务写入");
  return row.answer;
}

async function promote(runtime, { event, leaving, first, before }, input) {
  await submitReply(event, first, input);
  const after = await queueSnapshot(runtime, event);
  promotedLine(event, before, after, leaving, first);
  const transaction = await promotionTransaction(runtime, event, first, input);
  const expected = [{ kind: "waitlist_promoted", version: 1, recipients: [first] }];
  const messages = await retryWithoutDuplicates(runtime, event, expected, async () => {
    const retry = await submit(event, first, input);
    verify(retry.replayed === true, "同号补答未返回重放回执");
  });
  verify(
    isDeepStrictEqual(await queueSnapshot(runtime, event), after) &&
      (await promotionTransaction(runtime, event, first, input)) === transaction,
    "同号重放改写了答卷或报名结果",
  );
  return { after, expected, messages };
}

async function checkFull(
  runtime,
  { event, leaving, first, second },
  { after, expected, messages },
) {
  await submitReply(event, second, reply("纸鹤"));
  verify(isDeepStrictEqual(await queueSnapshot(runtime, event), after), "满员后补答扰动了报名");
  await counts(event, 1);
  await member(event, first, "active");
  await member(event, second, "waitlisted");
  const final = await receipts(runtime, event, expected);
  verify(isDeepStrictEqual(final, messages), "后一位补答时改写了原递补通知");
  for (const person of [leaving, first, second]) await checkInbox(event, person, final);
}

export async function verifyWaitlistReply(runtime, group) {
  const room = await stage("临时加必答题后退出", () => prepare(runtime, group));
  const input = reply("纸船");
  await stage("队首仅存草稿", () => saveDraft(runtime, room, input));
  const result = await stage("补答递补与同号重放", () => promote(runtime, room, input));
  await stage("满员后另一位补答和实际收件", () => checkFull(runtime, room, result));
}
