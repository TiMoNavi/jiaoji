import assert from "node:assert/strict";
import { createRequire } from "node:module";

const dbRequire = createRequire(new URL("../../packages/db/package.json", import.meta.url));
export const { sql } = dbRequire("drizzle-orm");

export async function rows(db, statement) {
  const result = await db.execute(statement);
  return Array.from(result.rows ?? result);
}

const owner = "bc112d38-fa55-449c-89c7-8cc338bd0304";
const attendee = "1ba93fb3-510f-4b79-a3db-cd5d12e199a5";
const legacyEvents = [
  {
    id: "a5f7edc1-d183-4cb4-b5c3-13188a08b101",
    title: "旧版纸桥工坊",
    policy: "open",
    code: "B3Q7MT",
  },
  {
    id: "a5f7edc1-d183-4cb4-b5c3-13188a08b102",
    title: "旧版制图交流会",
    policy: "approval",
    code: "B3Q7MV",
  },
];
const rosterOnly = "a5f7edc1-d183-4cb4-b5c3-13188a08b103";
const prefillOnly = "a5f7edc1-d183-4cb4-b5c3-13188a08b104";

function eventInfo(title) {
  return JSON.stringify({
    title,
    subtitle: "",
    keywords: [],
    description: "虚构的迁移验收活动",
    starts_at: "2037-03-20T01:00:00.000Z",
    ends_at: "2037-03-20T09:00:00.000Z",
    location: "云杉会客厅",
    organizer_name: "纸桥小组",
    capacity: 120,
    fee: "免费",
    highlights: [],
    agenda: [],
    notes: [],
  });
}

async function insertLegacyEvent(db, { id, title, policy, code }) {
  await db.execute(sql`INSERT INTO event.issued_invite_codes (code) VALUES (${code})`);
  await db.execute(sql`
    INSERT INTO event.events (id, status, kind, invite_code, join_policy, info, created_by)
    VALUES (${id}, 'published', 'casual', ${code}, ${policy}, ${eventInfo(title)}::jsonb, ${owner})
  `);
}

async function insertLegacyRoster(db, id, index) {
  const student = index ? "DEMO-002" : "DEMO-001";
  const prefill = JSON.stringify({
    name: index ? "沈图" : "陆禾",
    role: "设计师",
    skills: ["制图"],
    interests: ["纸艺"],
    material: "测试资料",
  });
  await db.execute(sql`
    INSERT INTO roster.rosters (event_id, methods, created_by)
    VALUES (${id}, '["student"]'::jsonb, ${owner})
  `);
  await db.execute(sql`
    INSERT INTO roster.entries
      (event_id, identity_key, student_id, prefill, status, claimed_by, claimed_at)
    VALUES (${id}, ${"s:" + student}, ${student}, ${prefill}::jsonb,
      ${index ? "claimed" : "unclaimed"}, ${index ? attendee : null},
      ${index ? "2026-12-20T01:00:00Z" : null})
  `);
}

async function snapshot({ event, roster }) {
  return {
    events: await rows(event, sql`SELECT to_jsonb(e) AS item FROM event.events e ORDER BY e.id`),
    codes: await rows(event, sql`SELECT code FROM event.issued_invite_codes ORDER BY code`),
    rosters: await rows(
      roster,
      sql`SELECT to_jsonb(r) AS item FROM roster.rosters r ORDER BY r.event_id`,
    ),
    entries: await rows(
      roster,
      sql`SELECT to_jsonb(e) AS item FROM roster.entries e ORDER BY e.id`,
    ),
  };
}

function rejects(db, statement, code) {
  return assert.rejects(
    () => rows(db, statement),
    (error) => (error.cause?.code ?? error.code) === code,
    "数据库约束没有按预期拦截无效值 " + code,
  );
}

const rosterDraft = () => sql`
  INSERT INTO event.events (id, join_policy, info, created_by)
  VALUES (${rosterOnly}, 'roster', ${eventInfo("仅名单样例")}::jsonb, ${owner})
`;

export async function seedLegacy(databases) {
  const { event, roster } = databases;
  await rejects(event, rosterDraft(), "23514");
  for (const [index, sample] of legacyEvents.entries()) {
    await insertLegacyEvent(event, sample);
    await insertLegacyRoster(roster, sample.id, index);
  }
  const baseline = await snapshot(databases);
  assert.deepEqual(
    baseline.events.map(({ item }) => item.join_policy),
    ["open", "approval"],
  );
  assert.equal(baseline.codes.length, 2);
  assert.equal(baseline.rosters.length, 2);
  assert.equal(baseline.entries.length, 2);
  assert.ok(baseline.entries.every(({ item }) => !Object.hasOwn(item, "class_name")));
  assert.ok(baseline.rosters.every(({ item }) => !Object.hasOwn(item, "admits")));
  assert.ok(baseline.events.every(({ item }) => !Object.hasOwn(item, "roster_change")));
  return baseline;
}

function priorColumns(before, after) {
  return before.map(({ item }) => {
    const row = after.find(
      ({ item: candidate }) => (candidate.id ?? candidate.event_id) === (item.id ?? item.event_id),
    );
    assert.ok(row, "升级丢失原有记录");
    return { item: Object.fromEntries(Object.keys(item).map((key) => [key, row.item[key]])) };
  });
}

export async function verifyLegacy(databases, before) {
  const after = await snapshot(databases);
  assert.deepEqual(priorColumns(before.events, after.events), before.events);
  assert.deepEqual(priorColumns(before.rosters, after.rosters), before.rosters);
  // 入场方式改造前没有短期预留，不应凭旧单位或旧名单推断班级和待认领人。
  assert.deepEqual(
    after.entries,
    before.entries.map(({ item }) => ({
      item: { ...item, class_name: null, legacy_admission_user_id: null },
    })),
  );
  assert.deepEqual(after.codes, before.codes);
  for (const { item } of after.events) {
    for (const field of ["roster_change", "roster_change_until", "latest_join"]) {
      assert.equal(Object.hasOwn(item, field), false, "事务合并后仍保留旧占位列 " + field);
    }
  }
  for (const { item } of after.rosters) {
    assert.equal(item.admits, item.event_id !== prefillOnly);
  }
  return after;
}

async function verifyConstraints({ event, roster }) {
  await rejects(
    event,
    sql`UPDATE event.events SET join_policy = 'invalid' WHERE id = ${rosterOnly}`,
    "23514",
  );
  await rejects(
    event,
    sql`UPDATE event.events SET join_policy = null WHERE id = ${prefillOnly}`,
    "23502",
  );
  await rejects(
    roster,
    sql`UPDATE roster.rosters SET admits = null WHERE event_id = ${rosterOnly}`,
    "23502",
  );
}

export async function verifyNewOptions(databases, before) {
  const { event, roster } = databases;
  const migrated = await verifyLegacy(databases, before);
  assert.equal(migrated.events.length, legacyEvents.length);
  assert.equal(migrated.rosters.length, legacyEvents.length);
  await event.execute(rosterDraft());
  await event.execute(sql`
    INSERT INTO event.events (id, info, created_by)
    VALUES (${prefillOnly}, ${eventInfo("预填样例")}::jsonb, ${owner})
  `);
  await roster.execute(sql`
    INSERT INTO roster.rosters (event_id, methods, created_by)
    VALUES (${rosterOnly}, '["student"]'::jsonb, ${owner})
  `);
  await roster.execute(sql`
    INSERT INTO roster.rosters (event_id, methods, created_by, admits)
    VALUES (${prefillOnly}, '["student"]'::jsonb, ${owner}, false)
  `);
  await verifyConstraints(databases);
  const updated = await verifyLegacy(databases, before);
  assert.deepEqual(
    updated.events.map(({ item }) => item.join_policy),
    ["open", "approval", "roster", "open"],
  );
  assert.equal(updated.rosters.length, 4);
  return updated;
}
