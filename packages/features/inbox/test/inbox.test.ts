import { expect, test } from "vitest";
import { readRoute } from "../src/route";
import { actionable, profileSource, resolveInbox } from "../src/rows";

const eventId = "b71927a3-5060-4c74-aba0-a53fe14a3444";
const grantId = "e26371e9-56b7-453d-b232-7164f923e657";
const peer = "1e57baeb-ff74-405e-a750-35545cbc1ea9";
const other = "9eafaa91-f22c-49f1-9a90-b16095c442d7";
const item = {
  id: grantId,
  event_id: eventId,
  requesterId: peer,
  requesterName: "试用同学甲",
  message: "一起画路线图吗",
  avatar_url: null,
  status: "pending",
  createdAt: "2026-12-22T10:00:00.000Z",
};
const contact = {
  grant_id: grantId,
  user_id: peer,
  name: "试用同学甲",
  channels: [{ kind: "email", label: "邮箱", value: "user@example.test" }],
};
const notice = { grantId, eventId };
const inbox = { incoming: [item], outgoing: [], contacts: [] };

test.each([
  [4, 19, true],
  [4, 15, false],
  [5, 0, false],
  [20, 0, true],
  [0, 20, true],
  [5, 20, true],
])("有留言 %i 条、没留言 %i 条合计，积压提示 %s", (withMessage, withoutMessage, paused) => {
  const incoming = Array.from({ length: withMessage + withoutMessage }, (_, index) => ({
    ...item,
    event_id: index ? other : eventId,
    id: other.slice(0, -2) + String(index).padStart(2, "0"),
    message: index < withMessage ? "想看路线" : index % 2 ? " " : null,
  }));
  const state = resolveInbox({ ...inbox, incoming }, { eventId });
  expect(state).toMatchObject({ withMessage, withoutMessage, paused });
  expect(state.rows).toHaveLength(1);
});

test("收信方可以先放着或同意，发件方可撤回、有无理由都能再补一次", () => {
  const id = grantId;
  const append = { id, action: "append", message: "一起画图吗" } as const;
  const withdraw = { id, action: "withdraw" } as const;
  const defer = { id, action: "defer" } as const;
  const received = resolveInbox(inbox, {}).rows[0];
  expect(actionable(received, defer)).toBe(true);
  expect(actionable(received, { id, decision: "accepted" })).toBe(true);
  expect(actionable(received, withdraw)).toBe(false);
  expect(actionable(received, append)).toBe(false);
  for (const message of [null, "写过了", " "]) {
    const outgoing = [{ ...item, targetId: peer, message }];
    const row = resolveInbox({ ...inbox, incoming: [], outgoing }, { tab: "outgoing" }).rows[0];
    expect(actionable(row, append)).toBe(true);
    expect(actionable({ ...row, item: { ...outgoing[0], supplemented: true } }, append)).toBe(
      false,
    );
    expect(actionable(row, withdraw)).toBe(true);
    expect(actionable(row, defer)).toBe(false);
    expect(actionable(row, { id, decision: "accepted" })).toBe(false);
    expect(actionable(row, { id: other, action: "withdraw" })).toBe(false);
  }
});

test("撤回的记录不再展示，也不能被当成脱离活动的授权", () => {
  const data = { ...inbox, incoming: [{ ...item, status: "revoked" }], contacts: [contact] };
  expect(resolveInbox(data, notice)).toMatchObject({ stale: true, rows: [], pending: 0 });
  expect(resolveInbox(data, { tab: "contacts" }).rows).toEqual([]);
});

test("介绍链接不传正文，完整保留场次、对象和推荐来源", () => {
  expect(
    readRoute({
      event_id: eventId,
      target_id: peer,
      recommendation_id: other,
      message: "不能替我发送",
    }),
  ).toEqual({ type: "compose", eventId, targetId: peer, recommendationId: other });
  expect(readRoute({ grant_id: grantId, event_id: eventId, tab: "incoming" })).toEqual({
    type: "list",
    ...notice,
    tab: "incoming",
  });
});
test.each([
  { target_id: peer },
  { recommendation_id: other },
  { tab: "bad" },
  { event_id: "" },
  { event_id: [eventId, eventId] },
  { event_id: eventId, target_id: peer, grant_id: grantId },
  { event_id: eventId, target_id: peer, recommendation_id: "../x" },
])("残缺或歧义引用不降级到普通发送 %j", (query) => {
  expect(readRoute(query).type).toBe("invalid");
});
test("本人待办始终优先，本场筛选不改变全局积压判断", () => {
  const others = Array.from({ length: 4 }, (_, index) => ({
    ...item,
    id: other.slice(0, -1) + index,
    event_id: other,
  }));
  const data = { ...inbox, pending_limit: 5, incoming: [...others, item] };
  const state = resolveInbox(data, notice);
  expect(state.rows.map((row) => row.id)).toEqual([grantId]);
  expect(state.pending).toBe(5);
  expect(state.paused).toBe(true);
  const after = resolveInbox(
    { ...data, incoming: [...others, { ...item, status: "ignored" }] },
    notice,
  );
  expect(after.pending).toBe(4);
  expect(after.paused).toBe(false);
  expect(after.rows[0].state).toBe("ignored");
});
test("同意通知跳到好友，只有当前同一人的交换渠道和同场反馈入口", () => {
  const data = { ...inbox, incoming: [{ ...item, status: "accepted" }], contacts: [contact] };
  const result = resolveInbox(data, notice);
  expect(result.tab).toBe("contacts");
  expect(result.rows[0]).toMatchObject({ contact, meeting: { grantId, eventId } });
  expect(resolveInbox(data, { ...notice, eventId: other })).toMatchObject({
    stale: true,
    rows: [],
  });
  expect(resolveInbox(inbox, { grantId: other })).toMatchObject({ stale: true, rows: [] });
});
test("未同意、已忽略、与本人申请不一致的连接均不可泄露", () => {
  for (const status of ["pending", "ignored", "accepted"]) {
    const mismatch = { ...contact, user_id: status === "accepted" ? other : peer };
    const data = { ...inbox, incoming: [{ ...item, status }], contacts: [mismatch] };
    expect(resolveInbox(data, { tab: "contacts" }).rows).toEqual([]);
    const { rows } = resolveInbox(data, { tab: "incoming" });
    expect(rows[0].contact).toBeUndefined();
    expect(rows[0].meeting).toBeUndefined();
  }
});
test("超期后独立连接仍可查看，不恢复旧活动的正文、来源或反馈", () => {
  const data = { ...inbox, incoming: [], contacts: [contact] };
  const result = resolveInbox(data, { grantId });
  expect(result.rows[0]).toMatchObject({ contact, state: "connected" });
  expect(result.rows[0].meeting).toBeUndefined();
  expect(result.rows[0].item).toBeUndefined();
  expect(resolveInbox(data, notice).stale).toBe(true);
});
test("已发送和被忽略在申请人一侧显示一致，未接受时无联系方式", () => {
  for (const status of ["pending", "sent", "ignored"]) {
    const data = {
      ...inbox,
      incoming: [],
      outgoing: [{ ...item, status, targetId: peer }],
      contacts: [contact],
    };
    const state = resolveInbox(data, notice);
    expect(state.tab).toBe("outgoing");
    expect(state.rows[0].state).toBe("sent");
    expect(state.rows[0].contact).toBeUndefined();
    expect(actionable(state.rows[0], { id: grantId, action: "withdraw" })).toBe(true);
    expect(actionable(state.rows[0], { id: grantId, action: "append", message: "补一句" })).toBe(
      true,
    );
    expect(profileSource(state.rows[0])).toEqual({
      ref: { eventId, targetId: peer },
      expected: { kind: "outgoing", id: grantId },
    });
  }
});
test("本人只能解除明确对应这名好友的授权，活动结束后的独立好友也可解除", () => {
  const change = { id: grantId, action: "disconnect", peer } as const;
  const standalone = resolveInbox({ ...inbox, incoming: [], contacts: [contact] }, { grantId });
  expect(actionable(standalone.rows[0], change)).toBe(true);
  expect(actionable(standalone.rows[0], { ...change, peer: other })).toBe(false);
  expect(actionable(standalone.rows[0], { ...change, id: other })).toBe(false);
  expect(actionable(resolveInbox(inbox, notice).rows[0], change)).toBe(false);
});
test("同一人跨场多次介绍只按确切请求显示，切换标签可退出通知定位", () => {
  const data = {
    ...inbox,
    incoming: [item, { ...item, id: other, status: "accepted" }],
    contacts: [{ ...contact, grant_id: other }],
  };
  expect(resolveInbox(data, {}).rows[0]).toMatchObject({ id: grantId, state: "pending" });
  expect(resolveInbox(data, { grantId: other, tab: "incoming" }).rows[0]).toMatchObject({
    id: other,
    state: "connected",
  });
  expect(resolveInbox(data, { grantId: other }, "outgoing")).toMatchObject({
    stale: false,
    rows: [],
  });
});

test("缺对方编号或重复的连接回执，不能认作本条已核实", () => {
  const row = { ...item, status: "accepted" };
  const mismatched = { ...row, requesterId: undefined };
  expect(
    resolveInbox({ ...inbox, incoming: [mismatched], contacts: [contact] }, { tab: "contacts" })
      .rows,
  ).toEqual([]);
  expect(
    resolveInbox({ ...inbox, incoming: [row], contacts: [contact, contact] }, { tab: "contacts" })
      .rows,
  ).toEqual([]);
  expect(
    resolveInbox({ ...inbox, incoming: [row, item], contacts: [contact] }, { tab: "contacts" })
      .rows,
  ).toEqual([]);
});

test("来件不用对方推荐号或公开地址，好友只用同场身份重新读画像", () => {
  const incoming = [{ ...item, recommendation_id: other }];
  const pending = resolveInbox({ ...inbox, incoming }, notice).rows[0];
  const ref = { eventId, targetId: peer };
  expect(profileSource(pending)).toEqual({ ref, grantId });
  const accepted = { ...item, recommendation_id: other, status: "accepted" };
  const data = { ...inbox, incoming: [accepted], contacts: [contact] };
  const friend = resolveInbox(data, { tab: "contacts" }).rows[0];
  expect(profileSource(friend)).toEqual({ ref, expected: { kind: "friend", id: grantId } });
  expect(profileSource({ ...friend, item: undefined })).toBeUndefined();
  expect(profileSource({ ...pending, item: { ...item, requesterId: "" } })).toBeUndefined();
  const sent = resolveInbox(
    { ...inbox, outgoing: [{ ...item, id: other, targetId: peer, recommendation_id: grantId }] },
    { tab: "outgoing" },
  ).rows[0];
  expect(profileSource(sent)).toEqual({
    ref: { ...ref, recommendationId: grantId },
    expected: { kind: "outgoing", id: other },
  });
});
