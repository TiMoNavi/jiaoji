import assert from "node:assert/strict";
import { rows, sql } from "../enrollment-upgrade-data.mjs";
import { withModules } from "./registration-runtime.mjs";
import { upgradePeople } from "./upgrade-data.mjs";

const { organizer, attendee, peer } = upgradePeople;
// 这些是第 74 条迁移时就有的模板、活动类别和报名规则，不能用当前模板默认值反推。
const examples = [
  ["hackathon", "hackathon", "approval"],
  ["academy", "custom", "roster"],
  ["academic", "academic", "open"],
  ["forum", "forum", "approval"],
  ["casual", "casual", "open"],
  ["custom", "custom", "open"],
].map(([template, kind, policy], index) => ({
  template,
  kind,
  policy,
  id: "20000000-0000-4000-8000-00000000000" + index,
  code: "QA7FP" + (index + 2),
  title: "旧版纸艺工坊" + (index + 1),
}));
const event = examples[0].id;
const oldNotice = "20000000-0000-4000-8000-000000000011";
const instant = "2036-01-01T00:00:00.000Z";

export async function seedTemplates(db) {
  await db.transaction(async (tx) => {
    for (const { template, kind, policy, id, code, title } of examples) {
      const info = {
        title,
        subtitle: "",
        keywords: [],
        description: "虚构旧场次",
        location: "纸艺小屋",
        starts_at: "2037-01-01T00:00:00.000Z",
        ends_at: "2037-01-02T00:00:00.000Z",
        organizer_name: "虚构薄荷",
        capacity: 1,
        fee: "",
        highlights: [],
        agenda: [],
        notes: [],
      };
      await tx.execute(sql`INSERT INTO event.issued_invite_codes(code) VALUES (${code})`);
      await tx.execute(sql`INSERT INTO event.events
        (id, status, invite_code, template_id, kind, join_policy, info, created_by)
        VALUES (${id},'published',${code},${template},${kind},${policy},${JSON.stringify(info)}::jsonb,${organizer})`);
      await tx.execute(sql`INSERT INTO signup.event_members(event_id,user_id,role,state,joined_at)
        VALUES (${id},${organizer},'organizer','active',now())`);
    }
  });
}

export async function seedQueue(db) {
  // 0003 已有候补及可撤销决定，但还没有本轮决定的起始版本。
  const review = {
    id: "20000000-0000-4000-8000-000000000012",
    action: "remove",
    by: organizer,
    due: instant,
  };
  await db.transaction(async (tx) => {
    await tx.execute(sql`INSERT INTO signup.event_members
      (event_id,user_id,state,decision_revision,waitlisted_at,pending_decision)
      VALUES (${event},${attendee},'pending',3,NULL,NULL),
        (${examples[2].id},${peer},'waitlisted',2,now(),${JSON.stringify(review)}::jsonb)`);
    await tx.execute(sql`INSERT INTO signup.event_members(event_id,user_id,state,joined_at)
      VALUES (${examples[2].id},${attendee},'active',now())`);
    // 两个旧结果和审批后产生的新结果故意同毫秒。不能只靠时间戳来筛掉旧申请。
    await tx.execute(sql`INSERT INTO notify.notifications
      (id,source_id,event_id,kind,target_id,version,occurred_at,recipient_id)
      VALUES (${oldNotice},'old-read',${event},'approval',${event},2,${instant},${attendee})`);
    await tx.execute(sql`INSERT INTO notify.delivery_queue
      (source_id,event_id,kind,target_id,version,occurred_at,recipient_ids,retry_at)
      VALUES ('old-queued',${event},'approval',${event},3,${instant},ARRAY[${attendee}::uuid],${instant})`);
  });
}

export async function seedAdmissionHistory(db) {
  // 0004 时已有待审、候补和普通在场记录。补齐各状态下有、无旧入场日期两组，
  // 跨场复用同一批人，防止把一个人的入场事实带到另一场。重排时间晚于原入场时间。
  const admitted = "2035-06-01T08:00:00.123456Z";
  const reapplied = "2035-06-02T08:00:00.654321Z";
  await db.execute(sql`INSERT INTO signup.event_members
    (event_id,user_id,state,joined_at,waitlisted_at,decision_revision,first_decision_version)
    VALUES
      (${examples[3].id},${attendee},'active',NULL,NULL,1,1),
      (${examples[3].id},${peer},'pending',${admitted},NULL,1,2),
      (${examples[4].id},${attendee},'active',${admitted},NULL,0,1),
      (${examples[4].id},${peer},'waitlisted',${admitted},${reapplied},1,2),
      (${examples[5].id},${attendee},'left',${admitted},NULL,1,1),
      (${examples[5].id},${peer},'left',NULL,NULL,1,1),
      (${examples[1].id},${attendee},'removed',NULL,NULL,1,1),
      (${examples[1].id},${peer},'removed',${admitted},NULL,1,1)`);
}

async function checkAdmissionHistory(signup) {
  const { id, code } = examples[3];
  const membership = () => signup.membership(id, attendee);
  const original = await membership();
  assert.ok(original.state === "active" && original.joined_at === null, "旧在场记录被补造日期");
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) {
      const applied = await signup.join(attendee, code);
      assert.equal(applied.state, "pending", "旧成员重新申请未进入待审核");
    }
    await signup.leave(attendee, id);
    const member = await membership();
    assert.ok(
      member.state === "left" && member.has_joined === true && member.joined_at === null,
      "退出或撤回重新申请后，旧入场事实丢失或日期被补造",
    );
  }
  for (const index of [3, 4]) {
    const member = await signup.membership(examples[index].id, peer);
    assert.ok(member.joined_at === null && !("has_joined" in member), "待审或候补暴露历史入场信息");
  }
}

async function checkTemplates(service) {
  for (const { id, code, title, template, kind, policy } of examples) {
    const original = await service.get(organizer, id);
    assert.ok(
      original.is_owner &&
        original.status === "published" &&
        original.template_id === template &&
        original.kind === kind &&
        original.code === code &&
        original.info.title === title &&
        original.join_policy === policy &&
        !original.registration_paused &&
        !original.cancellation,
      "旧模板活动读取异常 " + template,
    );
    await service.update(organizer, id, { registration_paused: true });
    const changed = await service.get(organizer, id);
    assert.ok(
      changed.registration_paused &&
        changed.template_id === template &&
        changed.info.title === title &&
        changed.code === code,
      "旧模板活动不能正常管理 " + template,
    );
  }
}

async function queueCurrentDecision(db) {
  const requests = await rows(
    db,
    sql`SELECT payload FROM shared.outbox
    WHERE key=${event} AND topic='notification.requested'`,
  );
  const request = requests[0]?.payload;
  assert.ok(
    requests.length === 1 &&
      request.kind === "approval" &&
      request.event_id === event &&
      request.target_id === event &&
      request.version === 4 &&
      request.occurred_at === instant &&
      request.recipient_ids.length === 1 &&
      request.recipient_ids[0] === attendee,
    "新审批没有只产生一次第 4 版决定",
  );
  // 升级专项没有外部进程，仅把已核对过的业务请求交给实际投递器。
  await db.execute(sql`INSERT INTO notify.delivery_queue
    (source_id,event_id,kind,target_id,version,occurred_at,recipient_ids,retry_at)
    VALUES ('current-approval',${event},${request.kind},${event},${request.version},${request.occurred_at},
      ARRAY[${attendee}::uuid],${instant})`);
}

async function verifyWindow(db, signup, notify) {
  const who = { event_id: event, user_id: attendee, confirmed: [] };
  const page = () => notify.internal.page(who);
  const open = (id) => notify.internal.open({ ...who, id });
  const original = await signup.membership(event, attendee);
  assert.ok(
    original.state === "pending" && original.first_decision_version === 4,
    "旧待审第 3 版没有从第 4 版重新计算",
  );
  assert.equal((await page()).unread_count, 0, "待审核时旧决定仍未读");
  await signup.setMember(organizer, event, attendee, "approve");
  assert.equal((await signup.membership(event, attendee)).state, "active", "旧报名未通过");
  assert.equal(await notify.flush(), 1, "旧审批任务没有被处理");
  const [remaining] = await rows(
    db,
    sql`SELECT
    (SELECT count(*)::int FROM notify.delivery_queue WHERE event_id=${event}) AS queued,
    (SELECT count(*)::int FROM notify.notifications WHERE event_id=${event}) AS sent`,
  );
  assert.ok(!remaining.queued && remaining.sent === 1, "本轮审批后误投旧任务或未清空旧队列");
  assert.equal((await page()).items.length, 0, "重新入场后出现旧审批");
  assert.equal((await open(oldNotice)).status, "expired", "能从旧审批打开新申请");
  await queueCurrentDecision(db);
  assert.equal(await notify.flush(), 1, "新审批没有被投递");
  const { items, unread_count } = await page();
  assert.ok(
    unread_count === 1 && items.length === 1 && items[0].kind === "approval",
    "本轮应只有一条审批通知",
  );
  const opened = await open(items[0].id);
  assert.ok(
    opened.status === "available" &&
      opened.target.version === 4 &&
      opened.target.event_id === event,
    "新审批没有打开本轮活动",
  );
}

async function probe(db, modules, load) {
  const { createNotifyService } = await load("@jiaoji/notify/service");
  const { createEventService } = await load("@jiaoji/event");
  const { createRosterApi } = await load("@jiaoji/roster/public");
  const clock = () => new Date(instant);
  const cards = async (ids) => new Map(ids.map((id) => [id, { id, status: "active" }]));
  const events = modules.eventAccess(db, cards);
  const signup = modules.createSignupService(db, {
    cards,
    events,
    clock,
    rosters: { eligibleUsers: modules.eligibleUsers },
  });
  const signups = modules.createSignupApi(signup);
  const identity = { cards: async ({ ids }) => ({ cards: [...(await cards(ids)).values()] }) };
  const notify = createNotifyService(db, { identity, events, signups, clock });
  const rosters = createRosterApi(db, { events, signups, clock });
  await verifyWindow(db, signup, notify);
  await checkAdmissionHistory(signup);
  await checkTemplates(createEventService(db, clock, undefined, signups, cards, rosters));
}

export async function checkUpgradeBehavior(db) {
  // 验证实际写入，但使升级后保留下来的旧报名、名单和通知与新版本重跑前完全一致。
  const complete = new Error("已完成验证");
  await withModules(async (modules, load) => {
    try {
      await db.transaction(async (tx) => {
        await probe(tx, modules, load);
        throw complete;
      });
    } catch (error) {
      if (error !== complete) throw error;
    }
  });
}
