import { afterEach, expect, it, vi } from "vitest";
import type { ActivityList, EventMember, MemberState } from "@jiaoji/schema";
import { updateDecisions, visibleMembers } from "../src/enrollment/members";
import { attendanceDesks, attendanceKey, markAttendance } from "../src/manage/attendees/attendance";
import { selectedRows } from "../src/manage/attendees/table";
import { excerpts } from "../src/manage/attendees/answers";
import { groupReceipts, outcome, mayUndo } from "../src/manage/attendees/receipts";

const decision = {
  id: "一批",
  action: "approve" as const,
  by: "管理人",
  due: "2030-06-01T08:00:00Z",
};
function member(user_id: string, state: MemberState): EventMember {
  return {
    user_id,
    state,
    role: "member",
    display_name: "同名",
    duties: [],
    has_profile: false,
    joined_at: null,
  };
}

afterEach(() => vi.unstubAllGlobals());

it("按服务端队列顺序列候补，保留同名成员，不混入已经离开和移出的人", () => {
  const items = [
    member("乙", "waitlisted"),
    member("用户", "left"),
    member("甲", "waitlisted"),
    member("申请", "pending"),
    member("离开", "removed"),
    member("已到", "active"),
  ];
  const { shown, counts } = visibleMembers({ items, filter: "waitlisted" });
  expect(shown.map((row) => row.user_id)).toEqual(["乙", "甲"]);
  expect(counts).toEqual({ pending: 1, active: 1, waitlisted: 2, removed: 1 });
});

it("审核者和创建者能撤销，其他管理员只能看处理进度", () => {
  expect(mayUndo(false, "管理人", decision)).toBe(true);
  expect(mayUndo(true, undefined, decision)).toBe(true);
  expect(mayUndo(false, "其他人", decision)).toBe(false);
  expect(mayUndo(false, undefined, decision)).toBe(false);
});

it("旧决定与撤销的迟到响应不会替换新的决定，按原编号清掉仍在撤销期的整批", () => {
  const next = { ...decision, id: "下一批", action: "reject" as const };
  const rows = [
    { ...member("甲", "pending"), pending_decision: next },
    { ...member("乙", "pending"), pending_decision: decision },
    { ...member("丙", "pending"), pending_decision: decision },
  ];
  const stale = updateDecisions(rows, { ids: ["甲", "乙", "丙"], decision });
  expect(stale[0].pending_decision).toBe(next);
  const undone = updateDecisions(stale, { undo: decision.id });
  expect(undone.map((row) => row.pending_decision)).toEqual([next, null, null]);
});

it("撤销栏按批次合并，多人审核按复读后的实际结果提示排队或失败", () => {
  const items = [member("甲", "pending"), member("乙", "pending")];
  const groups = groupReceipts(items.map((row) => ({ ...row, pending_decision: decision })));
  expect(groups).toHaveLength(1);
  expect(outcome(groups[0], items)).toContain("未全部生效");
  expect(outcome(groups[0], [member("甲", "active"), member("乙", "waitlisted")])).toContain(
    "1 人排入候补",
  );
  expect(outcome({ ...groups[0], action: "reject" }, [])).toContain("不通过");
  expect(
    outcome(
      { ...groups[0], action: "remove" },
      items.map((row) => member(row.user_id, "removed")),
    ),
  ).toBe("已移出。");
});

it("卡片只预览第一条启用且非联系方式的回答，选项用中文说明", () => {
  const question = { required: false, active: true, kind: "short_text" as const };
  const result = excerpts({
    form: {
      event_id: "活动",
      version: 1,
      enabled: true,
      questions: [
        { ...question, id: "contact", label: "联系", target: "contact", contact_purpose: "通知" },
        { ...question, id: "old", label: "已停用", active: false },
        {
          ...question,
          id: "session",
          kind: "single_choice",
          label: "听哪场",
          options: [{ id: "noon", label: "中午" }],
        },
      ],
    },
    items: [
      {
        user_id: "一人",
        answers: [
          { question_id: "contact", value: "仅供主办方查看" },
          { question_id: "session", value: ["noon"] },
        ],
      },
      { user_id: "另一人", answers: [{ question_id: "old", value: "旧回答" }] },
    ],
  });
  expect([...result]).toEqual([["一人", { question: "听哪场", answer: "中午" }]]);
});

it("补签选择正确的场次并排除历史入场记录，普通成员不显示管理信息", () => {
  const data: ActivityList = {
    role: "organizer",
    participant: false,
    onsite: true,
    items: [
      {
        kind: "checkin",
        title: "签到",
        id: "第一场",
        version: 1,
        open: true,
        links: {},
        config: { item_id: null, opens_at: null },
        data: {
          checked_in_at: null,
          session_label: "主会场",
          present: [
            { user_id: "甲", at: "2030-06-01T08:00:00Z", by: "scan" },
            { user_id: "乙", at: "2030-06-01T08:00:00Z", by: "organizer", historical: true },
          ],
        },
      },
    ],
  };
  expect(attendanceDesks(data)).toEqual([
    {
      id: "第一场",
      title: "签到 · 主会场",
      open: true,
      done: new Map([["甲", "2030-06-01T08:00:00Z"]]),
    },
  ]);
  expect(attendanceDesks({ ...data, role: "member" })).toEqual([]);
});

it("换签到台、换入场核对号或同一次入场重新签到，勾选和撤销确认都不能沿用", () => {
  function key(id = "会场", checkin_ref = "入场", at = "2030-01-01T00:00:00Z") {
    const desk = { id, title: "签到", open: true, opensAt: undefined, done: new Map([["甲", at]]) };
    const references = new Map([["甲", { user_id: "甲", display_name: "同名", checkin_ref }]]);
    return attendanceKey({ desk, references }, "甲");
  }
  expect(key()).toBe(key());
  expect(key("分会场")).not.toBe(key());
  expect(key("会场", "重新入场")).not.toBe(key());
  expect(key("会场", "入场", "2030-01-01T00:01:00Z")).not.toBe(key());
});

it("表头最多选中本栏前一千人，切换场次后不再有已选对象", () => {
  const ids = Array.from({ length: 1001 }, (_, i) => "报名人" + i);
  const desk = {
    id: "甲",
    title: "签到",
    open: true,
    opensAt: undefined,
    done: new Map<string, string>(),
  };
  const attendance = { desk, references: undefined };
  const { first } = selectedRows(ids, attendance, new Set());
  expect(first).toEqual(ids.slice(0, 1000));
  const picked = new Set(first.map((id) => attendanceKey(attendance, id)));
  const same = selectedRows(ids, attendance, picked);
  expect(same.full).toBe(true);
  expect(same.selected).toEqual(first);
  const other = { ...attendance, desk: { ...desk, id: "乙" } };
  expect(selectedRows(ids, other, picked).selected).toEqual([]);
});

const signedAt = "2030-06-01T08:00:00Z";
function attendanceReply(id: string, signed: boolean) {
  const row = { user_id: "甲", at: signedAt, by: "organizer" as const };
  const view: ActivityList["items"][number] = {
    id,
    kind: "checkin",
    title: "签到",
    open: true,
    version: 1,
    links: {},
    config: { item_id: null, opens_at: null },
    data: {
      checked_in_at: signed ? null : signedAt,
      present: [{ ...row, user_id: "乙" }, signed ? row : { ...row, historical: true }],
    },
  };
  return Response.json(view);
}

it("补签带上本次核对号，网络中断重发同一次操作，不同入场和纠正用新编号", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockRejectedValueOnce(new Error("模拟超时"))
    .mockImplementation(async (_, init) =>
      attendanceReply("现场", JSON.parse(String(init?.body)).input.present),
    );
  vi.stubGlobal("fetch", request);
  const mark = markAttendance();
  const path = "/events/活动/activities/现场";
  await expect(mark(path, "甲", true, "本次")).rejects.toThrow("网络");
  await mark(path, "甲", true, "本次");
  await mark(path, "甲", false, "本次");
  await mark(path, "甲", true, "又一次");
  const packets = request.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
  expect(packets[0]).toEqual(packets[1]);
  expect(packets[1].input).toEqual({ user_id: "甲", present: true, checkin_ref: "本次" });
  expect(packets[2].input.present).toBe(false);
  expect(new Set(packets.map((packet) => packet.request_id)).size).toBe(3);
});

it.each([true, false])(
  "操作 %s 已落库但丢失响应，反向操作后再做不会重放旧结果",
  async (present) => {
    const seen = new Set<string>();
    let signed = !present;
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockImplementation(async (_, init) => {
        const { request_id, input } = JSON.parse(String(init?.body));
        if (!seen.has(request_id)) {
          seen.add(request_id);
          signed = input.present;
          if (seen.size === 1) throw new Error("模拟丢失响应");
        }
        return attendanceReply("会场", signed);
      }),
    );
    const mark = markAttendance();
    const change = (value: boolean) => mark("/会场", "甲", value, "同一次入场");
    await expect(change(present)).rejects.toThrow("网络");
    expect(signed).toBe(present);
    await change(!present);
    expect(signed).toBe(!present);
    await change(present);
    expect(signed).toBe(present);
    expect(seen.size).toBe(3);
  },
);

it.each([true, false])(
  "操作 %s 丢失响应后另一页已反向处理，重试提示核对，直到本人重新决定才换号",
  async (present) => {
    const ids: string[] = [];
    let signed = !present;
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      const { request_id, input } = JSON.parse(String(init.body));
      if (!ids.includes(request_id)) signed = input.present;
      ids.push(request_id);
      if (ids.length === 1) throw new Error("模拟丢失响应");
      return attendanceReply("会场", signed);
    });
    const mark = markAttendance();
    const retry = () => mark("/会场", "甲", present, "本次", present ? undefined : signedAt);
    await expect(retry()).rejects.toThrow("网络");
    expect(signed).toBe(present);
    signed = !present;
    await expect(retry()).rejects.toThrow(/签到状态已变化.*核对/);
    expect(ids).toEqual([ids[0], ids[0]]);
    expect(signed).toBe(!present);
    await retry();
    expect(ids).toHaveLength(3);
    expect(ids[2]).not.toBe(ids[0]);
    expect(signed).toBe(present);
  },
);

it.each([true, false])(
  "操作 %s 丢失响应后，只有补读同一场的本次记录并看到生效才清掉请求号",
  async (present) => {
    const ids: string[] = [];
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      ids.push(JSON.parse(String(init.body)).request_id);
      throw new Error("模拟断网");
    });
    const mark = markAttendance();
    const retry = () => mark("/会场", "甲", present, "本次", present ? undefined : signedAt);
    const signed = new Map([["甲", signedAt]]);
    const absent = new Map([["乙", signedAt]]);
    const before = present ? absent : signed;
    const after = present ? signed : absent;
    await expect(retry()).rejects.toThrow("网络");
    mark.observe("/其他会场", after);
    mark.observe("/会场", before);
    await expect(retry()).rejects.toThrow("网络");
    expect(ids[1]).toBe(ids[0]);
    mark.observe("/会场", after);
    mark.observe("/会场", before);
    await expect(retry()).rejects.toThrow("网络");
    expect(ids[2]).not.toBe(ids[0]);
  },
);

it("别的会场、缺少管理名单或核对号不一致的响应不能用来确认结果", async () => {
  const row = { user_id: "甲", at: signedAt, by: "organizer", checkin_ref: "上次" };
  const data = { checked_in_at: null };
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(attendanceReply("其他会场", false))
    .mockResolvedValueOnce(Response.json({ id: "会场", data }))
    .mockResolvedValueOnce(Response.json({ id: "会场", data: { ...data, present: [row] } }));
  vi.stubGlobal("fetch", request);
  const mark = markAttendance();
  await expect(mark("/会场", "甲", false, "本次")).rejects.toThrow("无法核实");
  await expect(mark("/会场", "甲", false, "本次")).rejects.toThrow("无法核实");
  await expect(mark("/会场", "甲", true, "本次")).rejects.toThrow("签到状态已变化");
});
