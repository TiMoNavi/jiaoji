import { isDeepStrictEqual } from "node:util";
import { verify } from "./registration-runtime.mjs";

export const membershipChange = "event.member.changed";
export const notification = "notification.requested";

// 只看本轮场次。投递器可随时更新 delivered_at，投递前后的同一条事件只计一次。
export async function registrationRecords({ admin }, event) {
  const all = await admin`
    select user_id, role, state, decision_revision, admission_id, joined_at is not null as joined
    from signup.event_members where event_id = ${event.id} order by user_id`;
  const owners = all.filter((row) => row.role === "organizer");
  verify(
    owners.length === 1 && owners[0].user_id === event.host.id && owners[0].state === "active",
    "本场创建者身份或状态不符",
  );
  const messages = await admin`
    select id, topic, payload from shared.outbox where key = ${event.id}
      and (topic = ${membershipChange} or (topic = ${notification} and payload->>'kind' = 'approval'))
    order by id`;
  const answers = await admin`
    select user_id, version, submission_id, xmin::text as row_version from roster.registration_answers
    where event_id = ${event.id} order by user_id, version`;
  const entries = await admin`
    select id, status, claimed_by, claimed_at is not null as claimed from roster.entries
    where event_id = ${event.id} order by id`;
  const checks = await admin`
    select entry_id, user_id, method from roster.registration_clearances
    where event_id = ${event.id} order by entry_id`;
  return {
    members: all.filter((row) => row.user_id !== event.host.id),
    messages: [...messages],
    answers: [...answers],
    entries: [...entries],
    checks: [...checks],
  };
}

export async function unchanged(runtime, event, original) {
  const current = await registrationRecords(runtime, event);
  verify(isDeepStrictEqual(current, original), "失败后成员、事件、答卷或名单核验记录发生了变化");
  const [notices] = await runtime.admin`
    select count(*)::int as total from notify.notifications
    where event_id = ${event.id} and kind = 'approval'`;
  verify(notices.total === 0, "失败后留下审批通知，数量 " + notices.total);
}

export async function noAdmission(runtime, event) {
  const snapshot = await registrationRecords(runtime, event);
  verify(!snapshot.members.length, "应当没有报名记录，实际 " + snapshot.members.length + " 人");
  verify(
    !snapshot.messages.length,
    "不应写入报名或审批事件，实际 " + snapshot.messages.length + " 条",
  );
  return snapshot;
}

export async function oneAdmission(runtime, event, person, state, approved = false) {
  const current = await registrationRecords(runtime, event);
  const { members, messages } = current;
  verify(members.length === 1, "应当只有一名参加者，实际 " + members.length + " 人");
  const [row] = members;
  verify(
    row.user_id === person.id &&
      row.role === "member" &&
      row.state === state &&
      row.joined === (state === "active") &&
      row.decision_revision === Number(approved) &&
      row.admission_id,
    "入场者、资格、申请状态或审批次数与报名结果不符",
  );
  const changes = messages.filter((message) => message.topic === membershipChange);
  const expected = approved ? ["pending", "active"] : [state];
  verify(
    changes.length === expected.length,
    "成员变更事件数量不符，实际 " + changes.length + " 条",
  );
  for (const [index, { payload }] of changes.entries()) {
    verify(
      payload.event_id === event.id &&
        payload.user_id === person.id &&
        payload.state === expected[index],
      "成员变更事件归属或状态不符",
    );
  }
  verifyApproval(messages, event, person, approved);
  return current;
}

function verifyApproval(messages, event, person, approved) {
  const approvals = messages.filter((message) => message.topic === notification);
  verify(
    approvals.length === Number(approved),
    "审批事件数量不符，实际 " + approvals.length + " 条",
  );
  if (approved) {
    const { payload } = approvals[0];
    verify(
      payload.event_id === event.id &&
        payload.target_id === event.id &&
        payload.version === 1 &&
        isDeepStrictEqual(payload.recipient_ids, [person.id]),
      "审批事件版本或收件人不符",
    );
  }
}
