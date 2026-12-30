import { duplicateRows, mappingProblem } from "../src/enrollment/roster-review";
import { afterEach, expect, it, vi } from "vitest";
import type { RegistrationAnswer, RegistrationForm, OwnedEvent, MemberState } from "@jiaoji/schema";
import {
  answerList,
  answerText,
  formProblem,
  missingRequired,
  requiresConsent,
} from "../src/enrollment/answers";
import {
  leaveEvent,
  loadMine,
  saveDraft,
  submitAnswers,
  retryTicket,
  readResponses,
} from "../src/enrollment/data";

import {
  approveAll,
  memberActions,
  visibleMembers,
  type MemberList,
} from "../src/enrollment/members";

const shared = { required: true, active: true };
const options = [
  { id: "day", label: "白天" },
  { id: "night", label: "晚上" },
];
const form: RegistrationForm = {
  event_id: "11111111-1111-4111-8111-111111111111",
  enabled: true,
  version: 3,
  questions: [
    { ...shared, id: "name", kind: "short_text", label: "怎么称呼你", prefill_field: "name" },
    { ...shared, id: "period", kind: "single_choice", label: "希望在哪场分享", options },
    { ...shared, id: "visits", kind: "multiple_choice", label: "可以到场的时间", options },
    { ...shared, id: "past", kind: "short_text", label: "上次参加的场次", active: false },
  ],
};
const mine = { eventId: form.event_id, code: "VZXY62" };
const suggested: RegistrationAnswer = { question_id: "name", value: "小湖" };
const answers: RegistrationAnswer[] = [
  suggested,
  { question_id: "period", value: "day" },
  { question_id: "visits", value: ["night", "day"] },
];
const prefill = [suggested];
afterEach(() => {
  vi.unstubAllGlobals();
});

it("不代填建议，忽略停用和外场题目，纯空格和未选的多选不能抵必答", () => {
  const blank = answerList(
    form,
    new Map([
      ["name", "   "],
      ["past", "1"],
      ["other", "不应提交"],
    ]),
  );
  expect(blank).toEqual([]);
  expect(missingRequired(form, blank)).toBe("怎么称呼你");
  expect(missingRequired(form, answers.slice(0, -1))).toBe("可以到场的时间");
  expect(missingRequired(form, answers)).toBeUndefined();
  expect(requiresConsent(blank, prefill)).toBe(false);
  expect(requiresConsent(answers, prefill)).toBe(true);
  expect(requiresConsent([{ question_id: "name", value: "小雨" }], prefill)).toBe(false);
});

it("按当时版本解释选项，答卷不显示内部编号", () => {
  expect(answerText(form.questions[0], answers)).toBe("小湖");
  expect(answerText(form.questions[1], answers)).toBe("白天");
  expect(answerText(form.questions[2], answers)).toBe("白天、晚上");
  expect(answerText(form.questions[1], [])).toBe("未填写");
  const invalid = {
    ...form.questions[1],
    options: [options[0], { ...options[1], label: " 白天 " }],
  };
  expect(formProblem({ ...form, questions: [invalid] })).toContain("重复");
  expect(formProblem(form)).toBe("");
});

it("本人可从邀请加载并保存，重试沿用原提交号，改答案另给一个", async () => {
  const request = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({}));
  vi.stubGlobal("fetch", request);
  const packet = { version: form.version, answers };
  await loadMine(mine);
  await saveDraft(mine, packet);
  const ticket = retryTicket(undefined, packet, true);
  await submitAnswers(mine, ticket);
  await submitAnswers(mine, retryTicket(ticket, packet, true));
  expect(retryTicket(ticket, { ...packet, answers: [] }, false).submission_id).not.toBe(
    ticket.submission_id,
  );
  const base = "/api/events/" + form.event_id + "/roster/form/mine";
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    base,
    base + "/draft",
    base + "/submit",
    base + "/submit",
  ]);
  expect(request.mock.calls[3][1]?.body).toEqual(request.mock.calls[2][1]?.body);
  for (const [, init] of request.mock.calls)
    expect(new Headers(init?.headers).get("X-Invite-Code")).toBe(mine.code);
  expect(JSON.parse(String(request.mock.calls[1][1]?.body))).toEqual(packet);
  expect(JSON.parse(String(request.mock.calls[3][1]?.body))).toEqual({
    ...packet,
    submission_id: ticket.submission_id,
    confirm_prefill: true,
  });
});

it("本人按历史版本读取，管理者按版本和人查询，权限失败不能假装答卷为空", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockImplementation(async () =>
      Response.json({ error: { code: "forbidden", message: "无法查看" } }, { status: 403 }),
    );
  vi.stubGlobal("fetch", request);
  await expect(loadMine({ eventId: mine.eventId }, 1)).rejects.toThrow("无法查看");
  await expect(readResponses(mine.eventId, 2, "demo")).rejects.toThrow("无法查看");
  const base = "/api/events/" + mine.eventId + "/roster/form";
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    base + "/mine?version=1",
    base + "/answers?version=2&user_id=demo",
  ]);
  expect(request.mock.calls[1][1]?.headers).toBeUndefined();
});

it("名单预览按选列检查样例重复，只提示文件行号；手机号和邮箱不出现在提醒里", () => {
  const columns = ["学号", "邮箱", "姓名"];
  const sample = [
    ["900.0", "demo@demo.invalid", "小晴"],
    ["901", "DEMO@demo.invalid", "小梁"],
    ["900", "", "小林"],
  ];
  const mapping = { 学号: "student_id", 邮箱: "email", 姓名: "name" } as const;
  expect(duplicateRows({ columns, sample, mapping })).toEqual([2, 3, 4]);
  expect(duplicateRows({ columns, sample, mapping: { 姓名: "name" } })).toEqual([]);
  expect(mappingProblem(mapping, ["phone"])).toContain("核验");
  expect(mappingProblem(mapping, ["student", "link"])).toBe("");
  expect(mappingProblem({ ...mapping, 别名: "name" }, ["link"])).toContain("一列");
});

function sampleMembers(): MemberList {
  const states: MemberState[] = ["pending", "removed", "pending", "active", "pending"];
  return {
    event: { id: mine.eventId } as OwnedEvent,
    items: states.map((state, i) => ({
      user_id: "applicant-" + i,
      display_name: "体验者" + i,
      state,
      role: "member",
      duties: [],
      joined_at: null,
      has_profile: false,
    })),
    filter: "pending",
    mode: "people",
    locked: false,
    refresh: vi.fn(async () => {}),
    readError: undefined,
    mark: vi.fn(),
    receipts: { by: "", undone: new Set<string>() },
    notice: "",
    setNotice: vi.fn(),
    busy: false,
    ended: false,
    error: "",
    setBusy: vi.fn(),
    setError: vi.fn(),
    setFilter: vi.fn(),
    load: vi.fn(async () => {}),
    deny: vi.fn(),
  };
}

it("批量审批保持服务端提交顺序，遇满额停止并刷新，不顺手恢复被移出的人", async () => {
  const list = sampleMembers();
  const { counts, shown } = visibleMembers(list);
  expect(counts).toEqual({ active: 1, pending: 3, removed: 1, waitlisted: 0 });
  expect(shown.map((member) => member.user_id)).toEqual([
    "applicant-0",
    "applicant-2",
    "applicant-4",
  ]);
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({ error: { code: "conflict", message: "名额已满" } }, { status: 409 }),
    );
  vi.stubGlobal("fetch", request);
  const refresh = vi.fn();
  await approveAll(list, refresh);
  expect(request.mock.calls.map(([url]) => String(url).split("/").at(-1))).toEqual(["batch"]);
  expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual({
    action: "approve",
    user_ids: ["applicant-0", "applicant-2", "applicant-4"],
  });
  expect(list.setError).toHaveBeenCalledWith("名额已满");
  expect(list.load).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalledTimes(1);
});

it("任免和移出、放回用独立接口，放回不附带任何原职责。本人退出只提交场次", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", request);
  const list = sampleMembers();
  const actions = memberActions(list, vi.fn());
  await actions.setDuties("applicant-3", ["judge", "staff"]);
  await actions.act("applicant-3", "remove");
  list.items![3].state = "removed";
  await actions.act("applicant-3", "approve");
  await actions.act("applicant-0", "reject");
  await leaveEvent(mine.eventId);
  const eventPath = "/api/events/" + mine.eventId;
  const target = eventPath + "/members/applicant-3";
  expect(request.mock.calls.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
    [target + "/duties", "PUT", JSON.stringify({ duties: ["judge", "staff"] })],
    [
      target,
      "PATCH",
      JSON.stringify({ action: "remove", undoable: true, expected_state: "active" }),
    ],
    [target, "PATCH", JSON.stringify({ action: "approve", expected_state: "removed" })],
    [
      eventPath + "/members/applicant-0",
      "PATCH",
      JSON.stringify({ action: "reject", undoable: true }),
    ],
    [eventPath + "/leave", "POST", undefined],
  ]);
  expect(list.load).toHaveBeenCalledTimes(4);
});

it("放回缺答时指向允许重新报名，只有明确操作才发送解除移出的请求", async () => {
  const list = sampleMembers();
  const refresh = vi.fn();
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json(
        {
          error: {
            code: "conflict",
            message: "请先补齐必答题",
            details: { registration_required: true },
          },
        },
        { status: 409 },
      ),
    )
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", request);
  const actions = memberActions(list, refresh);
  await actions.act("applicant-1", "approve");
  expect(list.setError).toHaveBeenCalledWith(expect.stringMatching(/必答题.*允许重新报名/));
  expect(request).toHaveBeenCalledTimes(1);
  await actions.act("applicant-1", "allow_reapply");
  const target = "/api/events/" + mine.eventId + "/members/applicant-1";
  expect(request.mock.calls.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
    [target, "PATCH", JSON.stringify({ action: "approve", expected_state: "removed" })],
    [target, "PATCH", JSON.stringify({ action: "allow_reapply" })],
  ]);
  expect(list.setNotice).toHaveBeenCalledWith(expect.stringContaining("已允许重新报名"));
  expect(list.load).toHaveBeenCalledTimes(2);
  expect(refresh).toHaveBeenCalledTimes(2);
});
it("通过前提交可撤销标记，整批撤销沿用服务端决定编号，候补手动递补需另选动作", async () => {
  const list = sampleMembers();
  const actions = memberActions(list, vi.fn());
  const decision = {
    action: "approve" as const,
    by: "主办人",
    id: "决定",
    due: "2030-06-01T08:00:00Z",
  };
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ decision }, { status: 202 }))
    .mockImplementation(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", request);
  await actions.act("applicant-0", "approve");
  expect(list.mark).toHaveBeenCalledWith({ ids: ["applicant-0"], decision });
  list.items![0].pending_decision = decision;
  await actions.undo(decision.id);
  expect(list.mark).toHaveBeenCalledWith({ undo: decision.id });
  await actions.act("applicant-0", "promote");
  expect(request.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
    { action: "approve", undoable: true },
    { action: "undo", decision_id: decision.id },
    { action: "promote" },
  ]);
  expect(list.setNotice).toHaveBeenCalledWith(expect.stringContaining("不会收到通知"));
});

it("已在撤销期的申请不会被全部通过重复选中，取消活动不提交任何写操作", async () => {
  const list = sampleMembers();
  list.items![2].pending_decision = {
    action: "reject",
    by: "甲",
    id: "决定",
    due: "2030-01-01T00:00:00Z",
  };
  const request = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", request);
  await approveAll(list, vi.fn());
  expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual({
    action: "approve",
    user_ids: ["applicant-0", "applicant-4"],
  });
  list.locked = true;
  const actions = memberActions(list, vi.fn());
  await actions.act("applicant-0", "approve");
  await actions.batch(["applicant-3"], "remove");
  await actions.setDuties("applicant-3", ["admin"]);
  expect(request).toHaveBeenCalledTimes(1);
});

it("补签仍在处理时也能按决定撤销，职责写入后要等名单读完才能再次修改", async () => {
  const list = sampleMembers();
  const request = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", request);
  list.busy = true;
  const actions = memberActions(list, vi.fn());
  await actions.undo("本人审核");
  expect(request).toHaveBeenCalledOnce();
  expect(list.receipts.undone.has("本人审核")).toBe(true);
  expect(list.setBusy).not.toHaveBeenCalled();
  list.busy = false;
  let finish = () => {};
  const waiting = new Promise<void>((done) => {
    finish = done;
  });
  list.load = vi.fn(() => waiting);
  const duties = actions.setDuties("applicant-3", ["staff"]);
  await vi.waitFor(() => expect(list.load).toHaveBeenCalled());
  expect(list.setBusy).toHaveBeenLastCalledWith(true);
  finish();
  await duties;
  expect(list.setBusy).toHaveBeenLastCalledWith(false);
});

it("审核首批不超过一千人，其他批次超限不发出，批量移出带上看到的候补状态", async () => {
  const list = sampleMembers();
  const sample = list.items![0];
  list.items = Array.from({ length: 1001 }, (_, i) => ({ ...sample, user_id: "申请" + i }));
  const ids = list.items.map((row) => row.user_id);
  const request = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", request);
  await approveAll(list, vi.fn());
  const actions = memberActions(list, vi.fn());
  await actions.batch(ids, "reject");
  expect(list.setError).toHaveBeenCalledWith(expect.stringContaining("1000 人"));
  list.items[0].state = "waitlisted";
  await actions.batch([ids[0]], "remove");
  expect(request.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
    { action: "approve", user_ids: ids.slice(0, 1000) },
    { action: "remove", user_ids: [ids[0]], expected_state: "waitlisted" },
  ]);
});
