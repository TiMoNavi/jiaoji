import { setTimeout as poll } from "node:timers/promises";
import { services, verify } from "./registration-runtime.mjs";

async function backend(runtime, tx) {
  const [row] = await tx.execute(
    "select pg_backend_pid() as pid, current_user as login, current_setting('application_name') as tag",
  );
  verify(
    Number.isInteger(row?.pid) && row.login === runtime.login && row.tag === runtime.tag,
    "事务不属于本轮的受限活动连接",
  );
  return row.pid;
}

// 只跟踪这两个已验明身份的后端。等锁者必须被判权事务的事务号锁直接挡住。
async function waitingFor(admin, holder, waiter) {
  const [result] = await admin`
    select exists (
      select 1 from pg_catalog.pg_locks w
      join pg_catalog.pg_locks h using (transactionid)
      where w.pid=${waiter} and h.pid=${holder}
        and w.locktype='transactionid' and not w.granted and w.mode='ShareLock'
        and h.locktype='transactionid' and h.granted and h.mode='ExclusiveLock'
        and h.pid=any(pg_catalog.pg_blocking_pids(w.pid))
    ) as blocked`;
  return result.blocked;
}

function beginCleanup(runtime, userId) {
  const started = Promise.withResolvers();
  let pending = true;
  const finished = runtime.db
    .transaction(async (tx) => {
      started.resolve(await backend(runtime, tx));
      await runtime.modules.invalidateActivityAdmissions(tx, userId);
    })
    .then(
      () => true,
      () => false,
    )
    .finally(() => {
      pending = false;
    });
  return {
    finished,
    pending: () => pending,
    pid: Promise.race([started.promise, finished.then(() => null)]),
  };
}

async function observe(runtime, holder, cleanup) {
  const waiter = await cleanup.pid;
  verify(waiter && holder !== waiter, "注销没有使用第二条受限连接");
  const deadline = Date.now() + 12_000;
  while (Date.now() < deadline) {
    verify(cleanup.pending(), "注销在判权事务提交前已结束");
    if (await waitingFor(runtime.admin, holder, waiter)) return;
    // 轮询仅为降低查询频率，超时永远失败。成功必须拿到上面两条锁和直接阻塞关系。
    await poll(20);
  }
  verify(false, "没有观察到注销直接等待本次判权事务");
}

function ordinary(member, eventId) {
  return (
    member?.event_id === eventId &&
    member.state === "active" &&
    member.role === "member" &&
    !member.duties.length
  );
}

export async function verifyMembershipLock(runtime, event, person) {
  const api = runtime.modules.createSignupApi(services(runtime).signup);
  const input = { event_id: event.id, user_id: person.id };
  const { items } = await api.memberships({ user_id: person.id });
  verify(
    items.length === 1 && ordinary(items[0], event.id),
    "注销样例必须只参加本例活动且没有职责",
  );
  let cleanup;
  try {
    await runtime.db.transaction(async (tx) => {
      const holder = await backend(runtime, tx);
      const { member } = await api.membership(input, tx);
      verify(ordinary(member, event.id), "事务内未核实本场普通成员");
      cleanup = beginCleanup(runtime, person.id);
      await observe(runtime, holder, cleanup);
      const current = await api.membership(input);
      verify(ordinary(current.member, event.id) && cleanup.pending(), "判权提交前成员已被清理");
    });
  } finally {
    // 先让外层事务提交或回滚释放锁，再排空另一连接，避免失败影响后续联调。
    await cleanup?.finished;
  }
  verify(await cleanup.finished, "判权提交后注销事务没有成功提交");
  verify((await api.membership(input)).member === null, "注销提交后仍能取得成员资格");
}
