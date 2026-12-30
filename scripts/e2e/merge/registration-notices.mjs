import { setTimeout as pause } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { sql } from "../enrollment-upgrade-data.mjs";
import { send } from "../registration-client.mjs";
import { notification } from "./registration-records.mjs";
import { verify } from "./registration-runtime.mjs";

export async function untilObserved(reason, check) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await pause(100);
  }
  verify(false, reason);
}

const ids = (people) => people.map((person) => person.id).sort();

export async function requestsFor({ admin, source }, event, expected) {
  const requests = await admin`
    select o.id::text as id, payload, delivered_at is not null as relayed from shared.outbox o
    where key = ${event.id} and topic = ${notification} order by o.id`;
  verify(requests.length === expected.length, "通知请求数量不符，实际 " + requests.length);
  return requests.map(({ id, payload, relayed }, index) => {
    const { kind, version, recipients } = expected[index];
    verify(
      payload.kind === kind &&
        payload.version === version &&
        payload.event_id === event.id &&
        payload.target_id === event.id &&
        isDeepStrictEqual([...payload.recipient_ids].sort(), ids(recipients)),
      "通知请求类型、场次、版本或收件人不符",
    );
    return { id: source + ":" + id, relayed, kind, version, recipients, at: payload.occurred_at };
  });
}

async function pending({ admin }, event) {
  return admin`select source_id, kind, version::int, target_id, recipient_ids
    from notify.delivery_queue where event_id=${event.id}`;
}

async function delivered({ admin }, event) {
  const messages = await admin`select n.id, n.source_id, n.kind, n.version::int, n.target_id,
      n.recipient_id, n.occurred_at, n.read_at, p.event_id is not null as processed
    from notify.notifications n left join shared.processed_events p
    on p.consumer='notify-inbox' and p.event_id=n.source_id
    where n.event_id=${event.id} order by n.id`;
  return [...messages];
}

export async function silent(runtime, event) {
  await requestsFor(runtime, event, []);
  verify(!(await pending(runtime, event)).length, "不应留下待发通知");
  verify(!(await delivered(runtime, event)).length, "不应收到通知");
}

// 临时持有本场的投递锁。实际消费进程仍能接收事件、登记任务，必须等事务结束才能写入收件箱。
export function observeEnqueue(runtime, event, expected, change) {
  return runtime.db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"notify:" + event.id}))`);
    await change();
    const [request] = await requestsFor(runtime, event, [expected]);
    const jobs = await untilObserved("没有观察到消费进程登记的递补任务", async () => {
      const rows = await pending(runtime, event);
      return rows.length && rows;
    });
    const [job] = jobs;
    verify(
      jobs.length === 1 &&
        job.source_id === request.id &&
        job.kind === expected.kind &&
        job.target_id === event.id &&
        job.version === expected.version &&
        isDeepStrictEqual(job.recipient_ids, ids(expected.recipients)),
      "递补任务来源、版本或收件人不符",
    );
    verify(!(await delivered(runtime, event)).length, "投递锁释放前有人收到了通知");
  });
}

function verifyRecipients(event, requests, messages) {
  for (const { id, recipients, kind, version, at } of requests) {
    const collection = messages.filter((item) => item.source_id === id);
    const actual = collection.map((item) => item.recipient_id).sort();
    verify(isDeepStrictEqual(actual, ids(recipients)), "通知漏发、重复或误投");
    verify(
      collection.every(
        (row) =>
          row.processed &&
          row.target_id === event.id &&
          row.kind === kind &&
          row.version === version &&
          row.read_at === null &&
          new Date(row.occurred_at).toISOString() === at,
      ),
      "投递记录未经过消费组或目标、时间不符",
    );
  }
}

export async function receipts(runtime, event, expected) {
  const total = expected.reduce((sum, item) => sum + item.recipients.length, 0);
  return untilObserved("站内通知投递超时", async () => {
    const requests = await requestsFor(runtime, event, expected);
    if (requests.some((row) => !row.relayed) || (await pending(runtime, event)).length) return;
    const messages = await delivered(runtime, event);
    verify(messages.length <= total, "收件箱出现额外通知");
    if (messages.length < total) return;
    verifyRecipients(event, requests, messages);
    return messages;
  });
}

export async function checkInbox(event, actor, messages) {
  const root = event.path + "/notifications";
  const page = await send(actor, root + "?limit=50");
  const expected = messages.filter((row) => row.recipient_id === actor.id);
  verify(
    page.unread_count === expected.length &&
      page.next_cursor === null &&
      page.items.length === expected.length,
    "本人未读数或实际收件数不符",
  );
  for (const row of expected) {
    const item = page.items.find((notice) => notice.id === row.id);
    verify(item?.kind === row.kind && item.read_at === null, "本人消息类型或未读状态不符");
    const opened = await send(actor, root + "/" + row.id + "/open");
    const target = opened.target;
    verify(
      opened.status === "available" &&
        target?.event_id === event.id &&
        target.target_id === event.id &&
        target.kind === row.kind &&
        target.version === row.version,
      "站内通知没有打开本次变更",
    );
  }
}

export async function retryWithoutDuplicates(runtime, event, expected, retry) {
  const before = await receipts(runtime, event, expected);
  await retry();
  const after = await receipts(runtime, event, expected);
  verify(isDeepStrictEqual(before, after), "重试改变了已经送达的消息");
  return after;
}
