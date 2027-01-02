import { isDeepStrictEqual } from "node:util";
import { draft, join, publish, send } from "../registration-client.mjs";
import { failPromotion } from "./registration-faults.mjs";
import { queue, rush } from "./registration-locks.mjs";
import {
  checkInbox,
  observeEnqueue,
  retryWithoutDuplicates,
  silent,
} from "./registration-notices.mjs";
import { membershipChange } from "./registration-records.mjs";
import { participants, services, verify } from "./registration-runtime.mjs";

export function waitlistWinner(results, people) {
  const winners = results.filter((result) => result.value?.state === "active");
  const queued = results.filter((result) => result.value?.state === "waitlisted");
  verify(
    results.length === participants && winners.length === 1 && queued.length === participants - 1,
    "入场 " + winners.length + " 人，候补 " + queued.length + " 人",
  );
  return people[results.indexOf(winners[0])];
}

// JS 的 Date 只到毫秒，不能用它判定同毫秒内入队的先后。
export async function queueSnapshot({ admin }, event) {
  const rows = await admin`
    select user_id, state, admission_id, decision_revision, waitlisted_at::text as waiting,
      joined_at::text as joined, pending_decision, first_decision_version
    from signup.event_members where event_id=${event.id} and role='member'
    order by waitlisted_at, user_id`;
  const changes = await admin`select payload from shared.outbox
    where key=${event.id} and topic=${membershipChange} order by id`;
  return { rows: [...rows], changes: changes.map(({ payload }) => payload) };
}

function checkLine(snapshot, expected, active) {
  const { rows } = snapshot;
  const present = rows.filter((row) => row.state === "active");
  verify(
    present.length === 1 &&
      present[0].user_id === active.id &&
      present[0].joined &&
      !present[0].waiting,
    "应当只有指定的一名参加者入场",
  );
  const waiting = rows.filter((row) => row.state === "waitlisted");
  verify(
    waiting.length === expected &&
      waiting.every(
        (row) =>
          row.waiting &&
          !row.joined &&
          row.decision_revision === 0 &&
          row.pending_decision === null &&
          row.first_decision_version === 1,
      ),
    "候补人数、排队时间或未入场身份不符",
  );
  verify(new Set(waiting.map((row) => row.waiting)).size === expected, "不同报名者排队时刻相同");
  return waiting;
}

async function checkManagement(event, active, waiting) {
  const details = await send(event.host, event.path);
  verify(
    details.member_count === 1 &&
      !details.pending_count &&
      details.waitlisted_count === waiting.length &&
      details.info.capacity === 1,
    "管理页的报名、待审、候补人数或上限错误",
  );
  const { items } = await send(event.host, event.path + "/members");
  const members = items.filter((row) => row.role === "member");
  const attending = members.filter((row) => row.state === "active");
  verify(
    members.length === waiting.length + 1 &&
      attending.length === 1 &&
      attending[0].user_id === active.id,
    "管理名单中多出参加者或入场人不符",
  );
  const displayed = members.filter((row) => row.state === "waitlisted");
  verify(
    displayed.length === waiting.length &&
      displayed.every((row, index) => row.waitlisted_at && row.user_id === waiting[index].user_id),
    "后台候补顺序与事务内排队时间不符",
  );
}

const change = (event, user_id, state) => ({ event_id: event.id, user_id, state });

export function initialLine(event, snapshot, people, winner) {
  const { rows, changes } = snapshot;
  const waiting = checkLine(snapshot, people.length - 1, winner);
  const ids = rows.map((row) => row.user_id).sort();
  verify(
    isDeepStrictEqual(ids, people.map((actor) => actor.id).sort()),
    "报名账号与参与抢位的人不符",
  );
  // 场次锁内的成员事件序号是另一份独立记录，不能拿请求返回的先后代替数据库中的顺序。
  const order = [
    change(event, winner.id, "active"),
    ...waiting.map((row) => change(event, row.user_id, "waitlisted")),
  ];
  verify(isDeepStrictEqual(changes, order), "入场及候补的成员事件顺序或数量不符");
  return waiting;
}

export function promotedLine(event, before, after, winner, promoted) {
  const waiting = checkLine(after, before.rows.length - 2, promoted);
  const original = before.rows.filter((row) => row.state === "waitlisted");
  verify(
    original[0].user_id === promoted.id && isDeepStrictEqual(waiting, original.slice(1)),
    "递补并非队首或变动了后续候补",
  );
  const leaving = after.rows.find((row) => row.user_id === winner.id);
  const admitted = after.rows.find((row) => row.user_id === promoted.id);
  verify(
    after.rows.length === before.rows.length &&
      leaving?.state === "left" &&
      admitted.decision_revision === 1 &&
      admitted.admission_id !== original[0].admission_id,
    "退出记录或递补后的入场身份不符",
  );
  const expected = [
    ...before.changes,
    change(event, winner.id, "left"),
    change(event, promoted.id, "active"),
  ];
  verify(isDeepStrictEqual(after.changes, expected), "重复退出造成了额外的成员变更");
  return waiting;
}

async function leaveTogether(runtime, event, winner, before) {
  const { signup } = services(runtime);
  const outcomes = await queue(runtime, event, async (start, observe, control) => {
    for (let i = 0; i < 2; i++) start(() => signup.leave(winner.id, event.id));
    await observe(2, 2);
    const held = await queueSnapshot({ admin: control }, event);
    verify(isDeepStrictEqual(held, before), "场次锁放行前退出或候补已经生效");
  });
  verify(outcomes.length === 2 && outcomes.every((row) => !row.error), "并发退出或重试失败");
}

async function checkPromotion(runtime, event, before, winner, promoted) {
  await failPromotion(runtime, event, winner, promoted);
  verify(
    isDeepStrictEqual(await queueSnapshot(runtime, event), before),
    "递补写入失败时未完整回滚",
  );
  await silent(runtime, event);
  const expected = { kind: "waitlist_promoted", version: 1, recipients: [promoted] };
  await observeEnqueue(runtime, event, expected, () =>
    leaveTogether(runtime, event, winner, before),
  );
  const messages = await retryWithoutDuplicates(runtime, event, [expected], () =>
    send(winner, event.path + "/leave", "POST", 204),
  );
  const after = await queueSnapshot(runtime, event);
  const waiting = promotedLine(event, before, after, winner, promoted);
  await checkManagement(event, promoted, waiting);
  await checkInbox(event, promoted, messages);
  await checkInbox(event, winner, []);
}

export async function verifyWaitlistRace(runtime, { host, people }) {
  const plan = await draft(host, "满员后依次候补", "open", { durationHours: 48 });
  await send(host, plan.path, "PATCH", 200, { capacity: 1 });
  const event = await publish(plan);
  const winner = waitlistWinner(await rush(runtime, event, people), people);
  const before = await queueSnapshot(runtime, event);
  const waiting = initialLine(event, before, people, winner);
  const promoted = people.find((actor) => actor.id === waiting[0].user_id);
  await checkManagement(event, winner, waiting);
  await join(event, promoted, "waitlisted");
  await send(promoted, event.path + "/activities", "GET", 404);
  await silent(runtime, event);
  await checkPromotion(runtime, event, before, winner, promoted);
  await send(promoted, event.path + "/activities");
}
