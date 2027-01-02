import { isDeepStrictEqual } from "node:util";
import { services, verify } from "./registration-runtime.mjs";
import {
  membershipChange,
  notification,
  noAdmission,
  oneAdmission,
  unchanged,
} from "./registration-records.mjs";

function causedBy(error, sqlState) {
  return error?.code === sqlState || error?.cause?.code === sqlState;
}

async function rejected(action) {
  const [result] = await Promise.allSettled([action()]);
  verify(result.status === "rejected", "中途出错的请求仍然成功");
  return result.reason;
}

// 只包住本次传给公开服务的数据库对象。事务、读写与回滚都由实际驱动执行。
function duringTransaction(db, run) {
  const scoped = Object.create(db);
  scoped.transaction = (work, options) => db.transaction((tx) => run(tx, work), options);
  return scoped;
}

export async function failEligibility(runtime, event, person) {
  const before = await noAdmission(runtime, event);
  let interrupted = false;
  async function eligibleUsers(tx, eventId, ids) {
    const eligible = await runtime.eligibleUsers(tx, eventId, ids);
    verify(eventId === event.id && isDeepStrictEqual(eligible, [person.id]), "缺少有效答卷");
    try {
      await tx.execute("SELECT 1 / 0");
    } catch (error) {
      interrupted = causedBy(error, "22012");
      throw error;
    }
    return eligible;
  }
  const { signup } = services(runtime, { eligibleUsers });
  const error = await rejected(() => signup.join(person.id, event.code));
  verify(interrupted && error.code === "unavailable", "资格校验故障未能阻止报名");
  await unchanged(runtime, event, before);
}

// 测试连接只在目标场次到达指定事件时，给这一条写入一个空键。
// 真实的 NOT NULL 约束令整笔事务失败，不创建触发器，也不修改任何数据库权限。
function rejectMessage(runtime, event, person, topic, trace) {
  const { signup } = services(runtime);
  return duringTransaction(runtime.db, async (tx, run) => {
    const scope = Object.create(tx);
    scope.insert = (table) => {
      if (table !== runtime.modules.outbox) return tx.insert(table);
      return {
        async values(input) {
          const [row] = Array.isArray(input) ? input : [input];
          verify(row.key === event.id, "写入不属于当前测试活动");
          if (row.topic !== topic) {
            const saved = await tx.insert(table).values(input);
            trace.push(row.topic);
            return saved;
          }
          const member = await signup.membership(event.id, person.id, tx);
          verify(member?.state === "active", "故障未发生在成员写入之后");
          trace.push(topic);
          return tx.insert(table).values({ ...row, key: null });
        },
      };
    };
    return run(scope);
  });
}

export async function failMessage(runtime, event, person, topic, approval = false) {
  const before = approval
    ? await oneAdmission(runtime, event, person, "pending")
    : await noAdmission(runtime, event);
  const trace = [];
  const db = rejectMessage(runtime, event, person, topic, trace);
  const { signup } = services(runtime, { db });
  const error = await rejected(() =>
    approval
      ? signup.setMember(event.host.id, event.id, person.id, "approve")
      : signup.join(person.id, event.code),
  );
  const expected = approval && topic === membershipChange ? [notification, topic] : [topic];
  verify(
    isDeepStrictEqual(trace, expected) && causedBy(error, "23502"),
    "未命中指定的数据库写入故障",
  );
  await unchanged(runtime, event, before);
}

export async function failPromotion(runtime, event, departing, next) {
  const trace = [];
  const db = rejectMessage(runtime, event, next, notification, trace);
  const { signup } = services(runtime, { db });
  const error = await rejected(() => signup.leave(departing.id, event.id));
  verify(
    isDeepStrictEqual(trace, [membershipChange, notification]) && causedBy(error, "23502"),
    "没有在首位候补入场后中断递补通知写入",
  );
}

export async function failClaim(runtime, event, person, proof) {
  const before = await noAdmission(runtime, event);
  verify(
    before.checks.length === 1 &&
      before.checks[0].user_id === person.id &&
      before.answers.length === 1 &&
      before.answers[0].submission_id &&
      before.entries.length === 1 &&
      before.entries[0].status === "unclaimed",
    "核验、已交答卷或待认领名单准备不完整",
  );
  const { signup } = services(runtime);
  let claimed = false;
  const db = duringTransaction(runtime.db, async (tx, run) => {
    const outcome = await run(tx);
    const member = await signup.membership(event.id, person.id, tx);
    claimed = outcome.result?.entry?.claimedBy === person.id && member?.state === "active";
    await tx.execute("SELECT 1 / 0");
    return outcome;
  });
  const { roster } = services(runtime, { db });
  const error = await rejected(() => roster.claim(person.id, proof));
  verify(claimed && causedBy(error, "22012"), "未在名单认领、入场写入后中断");
  await unchanged(runtime, event, before);
}
