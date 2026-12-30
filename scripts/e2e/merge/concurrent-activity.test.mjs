// 这里只核对观察条件和失败路径，不启动数据库。真实阻塞关系由合并专项里的 PostgreSQL 给出。
import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyMembershipLock } from "./membership-lock.mjs";
import { relayOutcome } from "./relay-capacity.mjs";

const event = { id: "paper" };
const person = { id: "guest" };

function testConnections(state) {
  const release = Promise.withResolvers();
  let order = 0;
  const modules = {
    eventAccess: () => ({}),
    createSignupService: () => state,
    createSignupApi: () => ({
      memberships: async () => ({ items: state.items }),
      membership: async (input, tx) => {
        assert.deepEqual(input, { event_id: event.id, user_id: person.id });
        if (tx) state.checked = tx.pid;
        return { member: state.items[0] ?? null };
      },
    }),
    createRosterService: () => ({}),
    invalidateActivityAdmissions: async (tx, id) => {
      assert.equal(id, person.id);
      assert.equal(tx.pid, 2);
      if (!state.early) await release.promise;
      state.items = [];
    },
  };
  const db = {
    async transaction(run) {
      const pid = ++order;
      const execute = async () => [{ pid, login: "restricted", tag: "fixture" }];
      try {
        return await run({ pid, execute });
      } finally {
        if (pid === 1) release.resolve();
      }
    },
  };
  return { db, modules };
}

function fixture() {
  const row = { event_id: event.id, role: "member", state: "active", duties: [] };
  const state = { items: [row], early: false, checked: null, observed: false };
  const runtime = {
    ...testConnections(state),
    login: "restricted",
    tag: "fixture",
    async admin(_sql, waiter, holder) {
      assert.equal(holder, state.checked);
      assert.equal(waiter, 2);
      state.observed = true;
      return [{ blocked: !state.early }];
    },
  };
  return { state, run: () => verifyMembershipLock(runtime, event, person) };
}

test("判权事务须持有被观察的连接，确认只有收到阻塞证据才允许后续通过", async () => {
  const { state, run } = fixture();
  await run();
  assert.equal(state.checked, 1);
  assert.ok(state.observed);
  assert.equal(state.items.length, 0);
});

test("没有观察到阻塞且注销先结束，不能把实验记成通过", async () => {
  const { state, run } = fixture();
  state.early = true;
  await assert.rejects(run(), /注销在判权事务提交前|判权提交前成员/);
});

test("专用账号如已参加别的场次，直接拒绝模拟注销", async () => {
  const { state, run } = fixture();
  state.items.push({ ...state.items[0], event_id: "other" });
  await assert.rejects(run(), /只参加本例活动/);
  assert.equal(state.checked, null);
  assert.equal(state.items.length, 2);
});

test("抢接龙只接受同一板块一份本人登记和一次真正满员，拒绝双成功、超时和其他冲突", () => {
  const board = { id: "board", kind: "relay" };
  const values = { note: "北门集合" };
  const attempts = [{ input: { values } }, { input: { values: { note: "南门集合" } } }];
  const mine = [{ mine: true, id: "only", values }];
  const data = { count: 1, can_submit: false, mine };
  const ok = { value: { status: 200, data: { ...board, data } } };
  const conflict = (message) => ({
    value: { status: 409, data: { error: { code: "conflict", message } } },
  });
  const full = conflict("名额已满，请等有人撤回后再试");
  const result = relayOutcome([ok, full], attempts, board);
  assert.equal(result.winner, attempts[0]);
  assert.equal(result.waiting, attempts[1]);
  assert.equal(result.key, "only");
  for (const other of [ok, { error: new Error() }, conflict("操作超时")])
    assert.throws(() => relayOutcome([ok, other], attempts, board));
  assert.throws(() => relayOutcome([full, ok], attempts, board));
  assert.throws(() => relayOutcome([ok, full], attempts, { id: "other" }));
});
