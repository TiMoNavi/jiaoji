import { setTimeout as pause } from "node:timers/promises";
import { participants, services, verify } from "./registration-runtime.mjs";

// 只统计与控制连接所持场次锁完全相同的锁。每次取新快照，否则首轮尚未建连的会话不可见。
export async function waiters(control, { tag, login }) {
  await control`select pg_stat_clear_snapshot()`;
  const [counts] = await control`
    select count(distinct w.pid)::int as total,
      (count(distinct w.pid) filter (where a.application_name = ${tag}))::int as entrants,
      (count(distinct w.pid) filter (where a.usename = ${login}))::int as restricted
    from pg_catalog.pg_locks h
    join pg_catalog.pg_locks w using (locktype, database, classid, objid, objsubid, mode)
    join pg_catalog.pg_stat_activity a on a.pid = w.pid
    where h.pid = pg_backend_pid() and h.granted and h.locktype = 'advisory'
      and not w.granted and w.pid <> pg_backend_pid()`;
  return counts;
}

async function blocked(control, runtime, waiting, count, entrants) {
  const end = Date.now() + 18_000;
  let total = 0;
  while (Date.now() < end) {
    verify(waiting(), "场次锁放行前已有请求结束");
    const observed = await waiters(control, runtime);
    total = observed.total;
    if (total === count && observed.entrants === entrants && observed.restricted === count) return;
    // 轮询只等待数据库给出证据，不以时间推断请求先后。
    await pause(20);
  }
  verify(false, "未观察到所需的受限等待连接，要求 " + count + " 个，观察到 " + total + " 个");
}

export async function queue(runtime, event, order) {
  const tasks = [];
  let results;
  let pending = 0;
  function start(action) {
    pending++;
    const result = Promise.resolve()
      .then(action)
      .then(
        (value) => ({ value }),
        (error) => ({ error }),
      )
      .finally(() => pending--);
    tasks.push(result);
    return result;
  }
  try {
    await runtime.admin.begin(async (control) => {
      await control`set local lock_timeout = '4s'`;
      await control`set local statement_timeout = '8s'`;
      await control`select pg_advisory_xact_lock(hashtext(${event.id.toLowerCase()}))`;
      const observe = (count, entrants) =>
        blocked(control, runtime, () => pending === tasks.length, count, entrants);
      await order(start, observe, control);
    });
  } finally {
    // 检查中断时也先释放场次锁，再等本轮所有请求结束，防止残留请求影响后续联调。
    results = await Promise.all(tasks);
  }
  return results;
}

export function winnerOf(results, people) {
  const winners = results.filter((result) => result.value?.state === "active");
  const full = results.filter(
    ({ error }) => error?.code === "conflict" && error.message === "名额已满",
  );
  verify(
    results.length === participants && winners.length === 1 && full.length === participants - 1,
    "入场 " + winners.length + " 人，业务满员 " + full.length + " 人",
  );
  return people[results.indexOf(winners[0])];
}

export async function rush(runtime, event, people) {
  verify(new Set(people.map((person) => person.id)).size === participants, "报名账号数不符");
  const { signup } = services(runtime);
  return queue(runtime, event, async (start, observe, control) => {
    for (const person of people) start(() => signup.join(person.id, event.code));
    await observe(participants, participants);
    const [before] = await control`select count(*)::int as entries from signup.event_members
      where event_id=${event.id} and role='member'`;
    verify(before.entries === 0, "放行前已经有人入场或排队");
  });
}

export async function lastSeat(runtime, event, people) {
  return winnerOf(await rush(runtime, event, people), people);
}

async function enteredInTime(entered, registration) {
  let timer;
  const deadline = new Promise((resolve) => {
    timer = setTimeout(() => resolve(false), 12_000);
  });
  try {
    const ready = await Promise.race([entered.promise, registration.then(() => false), deadline]);
    verify(ready, "报名没有进入主办方账号复核步骤");
  } finally {
    clearTimeout(timer);
  }
}

// 先让报名读到原门槛并核实主办方，再让主办方通过网关改规则。
// 两笔写入都已排到同一把锁上才放行。申请必须按排在前面的修改结果判断。
export async function changeDuringJoin(runtime, event, person, edit) {
  const entered = Promise.withResolvers();
  const resume = Promise.withResolvers();
  async function cards(ids) {
    const result = await runtime.cards(ids);
    verify(result.get(event.host.id)?.status === "active", "未核实本场主办方");
    entered.resolve(true);
    await resume.promise;
    return result;
  }
  const { signup } = services(runtime, { cards });
  const [registration, modification] = await queue(runtime, event, async (start, observe) => {
    const attempt = start(() => signup.join(person.id, event.code));
    try {
      await enteredInTime(entered, attempt);
      start(edit);
      await observe(1, 0);
    } finally {
      resume.resolve();
    }
    await observe(2, 1);
  });
  verify(!modification.error, "主办方变更未提交");
  return registration;
}
