// node --test --test-concurrency=1 apps/app/test/pages/member-home-contract.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { activityId, date, eventId, examples, info } from "./fixtures.mjs";
import { activitiesPath, configureMember, homePath } from "./member-home.mjs";

test("成员主页与旧邀请使用同一场活动、时段和本人签到记录", async () => {
  const fixture = { data: examples() };
  await configureMember(fixture, () => true);
  const home = fixture.data[homePath];
  assert.equal(home.event_id, eventId);
  assert.equal(home.as_of, date);
  for (const key of ["title", "location", "starts_at", "ends_at"])
    assert.equal(home.poster[key], info[key]);
  const here = home.phases.find((item) => item.id === home.current_phase);
  assert(here.starts_at <= date && date < here.until);
  const enabled = home.slots.filter((item) => item.status !== "closed");
  assert.deepEqual(
    enabled.map((item) => item.kind),
    ["checkin"],
  );
  const checkin = enabled[0].activity;
  assert.equal(checkin.activity_id, activityId);
  assert.equal(checkin.checked_in, true);
  const details = fixture.data[activitiesPath];
  assert.equal(details.role, "member");
  assert.equal(details.onsite, false);
  assert.equal(details.items[0].id, checkin.activity_id);
  assert.equal(details.items[0].title, checkin.title);
  assert.deepEqual(details.items[0].data, { checked_in_at: date });
});

test("现场资料以当前入场资格为准，待审和移出不放行，不能读其他场或替本人操作", async () => {
  let state = "pending";
  const fixture = { data: examples() };
  await configureMember(fixture, () => state === "active");
  for (state of ["pending", "active", "removed", "left", null]) {
    const active = state === "active";
    for (const key of [homePath, activitiesPath]) {
      assert.equal(fixture.allowed(key, "GET"), active);
      assert.equal(fixture.allowed(key, "POST"), false);
      assert.equal(fixture.allowed(key.replace(eventId, activityId), "GET"), false);
    }
    assert.equal(fixture.allowed("/events/" + eventId + "/members", "GET"), false);
  }
});

test("未发布可以进活动、看签到，只有推荐要求先做画像", async () => {
  for (const published of [false, true]) {
    const fixture = { data: examples() };
    await configureMember(fixture, () => true, published);
    const home = fixture.data[homePath];
    assert.equal(home.profile.state, published ? "published" : "empty");
    assert.equal(home.recommend.state, published ? "available" : "locked");
    assert.equal(fixture.allowed(activitiesPath, "GET"), true);
    assert.equal(fixture.allowed(homePath, "GET"), true);
  }
});
