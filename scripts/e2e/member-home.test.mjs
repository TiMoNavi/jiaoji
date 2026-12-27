import assert from "node:assert/strict";
import test from "node:test";
import { runMemberHome, checkEntry, checkMessages } from "./member-home.mjs";
import { checkAggregate, checkCsv } from "./member-home-feedback.mjs";
import { offline } from "./member-home-offline.mjs";

test("虚构成员经 HTTP 走完审批、会场与主线、画像解锁、反馈、导出和移出", async () => {
  await offline(async (room) => {
    await runMemberHome(room.alice, room.bob, room);
    assert.deepEqual(
      room.steps.map((step) => step.split(" ")[0]),
      ["U02", "U02", "B30", "B31", "U02"],
    );
  });
});

test("旧活动的返回入口、过期推荐锁和伪造通知都不能蒙混过关", () => {
  const recommend = {
    via: "team",
    action: "resume",
    state: "locked",
    return_to: { event_id: "B", via: "team" },
  };
  const home = { event_id: "A", profile: { state: "draft", action: "resume" }, recommend };
  assert.throws(() => checkEntry(home, "draft", "team"), /返回/);
  recommend.return_to.event_id = "A";
  checkEntry(home, "draft", "team");
  recommend.state = "available";
  assert.throws(() => checkEntry(home, "draft", "team"), /锁/);
  const page = { unread_count: 2, items: [{ id: 1 }, { id: 2 }, { id: 3 }] };
  assert.throws(() => checkMessages({ ...page }, page), /通知/);
  assert.throws(
    () => checkMessages({ unread_count: 1, items: page.items.slice(0, 2) }, page),
    /通知/,
  );
  assert.throws(() => checkMessages({ unread_count: 2, items: page.items.slice(1) }, page), /通知/);
});

test("小样本泄露人数、附加明细、导出夹带私人列或失败信息均会中止", () => {
  const title = "活动评价";
  const masked = { title, metrics: [{ label: "分档人数", value: "少于 5" }] };
  checkAggregate([masked], title);
  assert.throws(
    () => checkAggregate([{ title, metrics: [{ label: "分档人数", value: "1" }] }], title),
    /汇总/,
  );
  assert.throws(() => checkAggregate([{ ...masked, answer: "marker" }], title), /汇总/);
  assert.throws(() => checkAggregate([masked, masked], title), /汇总/);
  const header = '"姓名","状态","身份","入场时间","班级","报名答卷"';
  const row = '"折页同学","已入场","成员","2030","",""';
  checkCsv(header + "\r\n" + row);
  assert.throws(() => checkCsv(header + ',"见面反馈"\r\n' + row), /导出/);
  assert.throws(() => checkCsv(header + "\r\n" + row + ',"marker"'), /导出/);
  assert.throws(() => checkCsv(header + "\r\n" + row.replace(/""$/, '"marker"')), /导出/);
  assert.throws(() => checkCsv("请求失败"), /导出/);
});

test("登录与传输失败只留下固定步骤，不回放身份、邀请或响应正文", async () => {
  const fail = async () => {
    throw new Error("private-marker");
  };
  const actor = { id: "first", request: fail };
  const peer = { id: "second", request: fail };
  await assert.rejects(runMemberHome(actor, peer, { register: fail }), {
    message: "虚构成员未通过",
  });
  const register = async (id) => ({ id, request: fail });
  await assert.rejects(runMemberHome(actor, peer, { register }), { message: "建场和审批未通过" });
});
