// 只回放虚构响应，确保联调脚本能识别越界或漏读，不接入服务或模型。
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { assistantSchedule, visibleToMember } from "./preset-visibility.mjs";

const schedule = { id: randomUUID(), kind: "schedule" };
const scan = { id: randomUUID(), kind: "checkin" };
const event = { id: randomUUID() };
const path = "/api/events/" + event.id;
const title = "河岸观测";

function memberView(visible, changed = {}) {
  const slots = visible.map(({ id, kind }) => ({
    instance_id: id,
    kind,
    status: "available",
    activity: { activity_id: id, kind },
  }));
  const main = { button: { target: "info" }, steps: [] };
  const responses = {
    [path + "/activities"]: { items: visible },
    [path + "/home"]: { slots, main, issues: [], ended: false },
    [path + "/phases"]: { phases: [{}] },
    ...changed,
  };
  const guest = { request: async (url) => ({ status: 200, data: responses[url] }) };
  return visibleToMember({ boards: [schedule, scan], guest, path }, visible);
}

test("日程、分场签到依次补好，参加者接口、主页与时段按同一范围检查", async () => {
  await memberView([]);
  await memberView([schedule]);
  await memberView([schedule, scan]);
  await assert.rejects(memberView([], { [path + "/activities"]: { items: [scan] } }), /数量/);
  const home = await memberView([]);
  const changed = (change) => memberView([], { [path + "/home"]: { ...home, ...change } });
  await assert.rejects(changed({ slots: [{ instance_id: scan.id }] }), /编号/);
  const placeholder = { kind: schedule.kind, status: "closed" };
  await changed({ slots: [placeholder] });
  await assert.rejects(
    changed({ slots: [{ ...placeholder, status: "available" }] }),
    /未配好的入口/,
  );
  await assert.rejects(changed({ secondary: [schedule.kind] }), /未配好的入口/);
  const main = { ...home.main, steps: [{ target: schedule.kind }] };
  await assert.rejects(changed({ main }), /引导/);
  const phases = [{ guide: { button: { activity_id: scan.id } } }];
  await assert.rejects(memberView([schedule], { [path + "/phases"]: { phases } }), /时段表/);
  await assert.rejects(memberView([schedule], { [path + "/home"]: home }), /没有入口/);
  const unavailable = { kind: schedule.kind, status: "unavailable", instance_id: schedule.id };
  await assert.rejects(
    memberView([schedule], { [path + "/home"]: { ...home, slots: [unavailable] } }),
    /没有入口/,
  );
});

test("已配好板块的编号、类型和状态必须能在成员入口对上", async () => {
  const loaded = await memberView([schedule]);
  const slot = loaded.slots[0];
  const wrong = { ...schedule, kind: scan.kind };
  await assert.rejects(
    memberView([schedule], { [path + "/activities"]: { items: [wrong] } }),
    /缺少板块/,
  );
  for (const change of [
    { status: undefined },
    { activity: { kind: schedule.kind, activity_id: scan.id } },
  ]) {
    const home = { ...loaded, slots: [{ ...slot, ...change }] };
    await assert.rejects(memberView([schedule], { [path + "/home"]: home }), /没有入口/);
  }
});

function ask(available, overrides = {}) {
  const name = "activity.schedule";
  const capabilities = [{ name, available }];
  const host = { request: async () => ({ status: 200, data: { capabilities } }) };
  const guest = { id: randomUUID() };
  const assistant = {
    event_id: event.id,
    preset: "people",
    ref: "preset:people",
    purpose: "activity",
    enabled: true,
    selected_event: true,
    revision: "1",
    tools: available ? [name] : [],
    ...overrides.binding,
  };
  async function query(method, request) {
    assert.equal(request.event_id, event.id);
    if (method === "resolve") {
      assert.equal(request.user_id, guest.id);
      return { assistant };
    }
    assert.equal(method, "call");
    assert.equal(request.revision, assistant.revision);
    assert.equal(request.name, "activity_schedule");
    assert.equal(request.owner.userId, guest.id);
    assert.equal(request.owner.eventId, event.id);
    assert.equal(request.selected_event, true);
    const output = available ? { value: { items: [{ title }] } } : null;
    return { denied: available ? null : "没有开放", output, directives: [], ...overrides.call };
  }
  return assistantSchedule({ host, guest, event, query }, available ? title : undefined);
}

test("助手不展示未配置工具，越过清单直接调用也不能取得内容，补好后必须返回本场环节", async () => {
  await ask(false);
  await ask(true);
  await assert.rejects(ask(false, { binding: { tools: ["activity.schedule"] } }), /授权/);
  await assert.rejects(ask(true, { binding: { event_id: randomUUID() } }), /未核实/);
  await assert.rejects(ask(false, { call: { output: { value: {} } } }), /仍能读取/);
  await assert.rejects(ask(false, { call: { denied: null } }), /仍能读取/);
  await assert.rejects(ask(true, { call: { output: { value: { items: [] } } } }), /未能读到/);
});
