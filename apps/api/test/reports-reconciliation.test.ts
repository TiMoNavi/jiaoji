import { randomUUID } from "node:crypto";
import { AppError, createApp } from "@jiaoji/server";
import { type EventReport, type ReportSection } from "@jiaoji/schema";
import { expect, it, vi } from "vitest";
import { createReports, type ReportSources, toCsv } from "../src/reports";

const eventId = randomUUID(),
  host = randomUUID(),
  one = randomUUID(),
  two = randomUUID(),
  waiting = randomUUID(),
  removed = randomUUID(),
  left = randomUUID();
const firstAdmission = randomUUID();
const secondAdmission = randomUUID();
const origin = "https://reports.example.invalid";
const route = "/api/reports/events/" + eventId;
const actor = { event_id: eventId, user_id: host };
const organizer = { role: "organizer" as const, participant: true, onsite: true };
const participant = { role: "member" as const, participant: true, onsite: true };
const eventScore: ReportSection = {
  title: "活动评价",
  metrics: [{ label: "分档人数", value: "少于 5" }],
};
const meeting: ReportSection = {
  title: "见面反馈",
  metrics: [
    { label: "签到人数", value: "10" },
    { label: "聊过且有帮助", value: "5" },
    { label: "有帮助比例", value: "50%" },
  ],
};

function membership(id: string, state: string, organizer = false) {
  return {
    id,
    state,
    organizer,
    duties: id === one ? ["judge"] : [],
    joined_at: state === "active" ? "2031-01-18T02:00:00.000Z" : null,
  };
}

function registrations() {
  const members = [
    membership(host, "active", true),
    membership(one, "active"),
    membership(two, "active"),
    membership(waiting, "pending"),
    membership(removed, "removed"),
    membership(left, "left"),
  ];
  const current = [
    { id: one, role: "member" as const, admission_id: firstAdmission },
    { id: two, role: "member" as const, admission_id: secondAdmission },
  ];
  const standing = vi.fn<ReportSources["signups"]["standing"]>(async () => ({
    standing: organizer,
  }));
  const report = vi.fn(async () => ({ title: "虚构走读日", members }));
  const roster = vi.fn(async () => ({ members: current }));
  const cards = vi.fn<ReportSources["identity"]["cards"]>(async ({ ids }) => ({
    cards: ids.map((id) => ({
      id,
      displayName:
        id === host ? "虚构创建者" : id === left ? "访客 left@example.invalid" : "同名禾",
      status: "active",
      handle: null,
      avatarUpdatedAt: null,
    })),
  }));
  return { signups: { standing, report, roster }, identity: { cards } };
}

function reports() {
  const checkin = {
    name: "签到 2",
    columns: ["姓名", "签到时间", "方式", "到场状态", "关系网"],
    rows: [
      ["同名禾", "11:05", "管理员补签", "已签到", randomUUID()],
      ["同名禾", "", "", "未签到", "虚构配对"],
      ["旧姓名", "10:03", "扫码", "历史签到，入场待核实", "旧关系"],
    ],
    admission_ids: [secondAdmission, firstAdmission, null],
  };
  const report = vi.fn<ReportSources["activities"]["report"]>(async () => ({
    tables: [checkin, { name: "配对", columns: ["私人需要"], rows: [["保密"]] }],
    sections: [eventScore],
  }));
  const reconciliation = vi.fn<ReportSources["rosters"]["reconciliation"]>(async () => ({
    form_enabled: true,
    submitted: [secondAdmission],
    classes: [
      { admission_id: firstAdmission, class_name: "体验一班" },
      { admission_id: secondAdmission, class_name: "体验二班" },
    ],
  }));
  const feedbackSummary = vi.fn(async () => ({ sections: [meeting] }));
  const introductions = vi.fn(async () => ({ sent: 7, accepted: 2 }));
  return {
    checkin,
    users: registrations(),
    activities: { report },
    match: { feedbackSummary },
    contacts: { introductions },
    profiles: { publishedUserIds: async () => ({ ids: [one], public_ids: [] }) },
    rosters: { summary: async () => ({ total: 2, claimed: 2 }), reconciliation },
  };
}

function fixture() {
  const { users, checkin, ...more } = reports();
  const sources = { ...users, ...more };
  const { app } = createApp([createReports(async () => host, origin, sources).register]);
  const get = (table?: string) =>
    app.request(origin + route + (table ? "/export?table=" + encodeURIComponent(table) : ""));
  const summary = async () => (await (await get()).json()) as EventReport;
  return { ...sources, checkin, get, summary };
}

it("活动评价和见面汇总只给管理者，报表页不调用对账，不包含名单、内部编号或未批准表", async () => {
  const { summary, match, activities, rosters, identity } = fixture();
  const result = await summary();
  expect(result.tables).toEqual(["报名表", "签到 2"]);
  expect(result.sections).toEqual(expect.arrayContaining([eventScore, meeting]));
  expect(match.feedbackSummary).toHaveBeenCalledWith(actor);
  expect(activities.report).toHaveBeenCalledWith(actor);
  expect(rosters.reconciliation).not.toHaveBeenCalled();
  expect(identity.cards).not.toHaveBeenCalled();
  expect(JSON.stringify(result)).not.toMatch(
    /同名禾|体验一班|关系网|配对|admission|[a-f0-9]{8}-[a-f0-9]{4}-/,
  );
});

it("签到汇总只下载会场与人数对照，不拼入成员、班级、答卷或核对号", async () => {
  const { activities, summary, get, signups } = fixture();
  const previous = await activities.report(actor);
  const table = {
    name: "签到汇总",
    columns: ["明细文件", "会场与环节", "签到人次", "到场人数（去重）", "核对号", "姓名"],
    rows: [
      ["签到 2.csv", "乙场 · 纸桥工作坊 · 西厅", "1", "1", "1234-ABCD", "同名禾"],
      ["", "所有签到合计", "3", "2", "", ""],
    ],
  };
  activities.report.mockResolvedValue({ ...previous, tables: [...previous.tables, table] });
  expect((await summary()).tables).toEqual(["报名表", "签到 2", "签到汇总"]);
  signups.roster.mockClear();
  const response = await get("签到汇总");
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect((await response.text()).trimEnd().split("\r\n")).toEqual([
    '"明细文件","会场与环节","签到人次","到场人数（去重）"',
    '"签到 2.csv","乙场 · 纸桥工作坊 · 西厅","1","1"',
    '"","所有签到合计","3","2"',
  ]);
  expect(signups.roster).not.toHaveBeenCalled();
  expect((await get("签到汇总 2")).status).toBe(404);
});

it.each([
  [0, 0, false],
  [1, 0, true],
  [4, 4, true],
  [5, 0, false],
  [5, 5, false],
  [8, 5, true],
  [10, 5, false],
  [10, 6, true],
] as const)(
  "介绍发出 %i，接受 %i，任一小组或差额可反推时整组保护",
  async (sent, accepted, hidden) => {
    const { contacts, summary } = fixture();
    contacts.introductions.mockResolvedValue({ sent, accepted });
    const section = (await summary()).sections.find((row) => row.title === "连接")!;
    expect(section.metrics.length).toBeGreaterThan(0);
    const values = section.metrics.map((metric) => metric.value);
    if (hidden) expect(values.every((value) => value === "少于 5")).toBe(true);
    else expect(values).toEqual([String(sent), String(accepted)]);
  },
);

it("零成员不出现零分母，反馈不可用时仅提示重试，不带过时值", async () => {
  const { match, signups, summary } = fixture();
  expect((await summary()).sections).toContainEqual(meeting);
  signups.report.mockResolvedValue({ title: "空场", members: [] });
  match.feedbackSummary.mockRejectedValue(new Error("失效的示例"));
  const result = await summary();
  expect(result.sections).toContainEqual(eventScore);
  expect(JSON.stringify(result)).not.toMatch(/50%|\/ 0|NaN|Infinity|失效的示例/);
  expect(JSON.stringify(result)).toContain("重试");
});

it("报名导出按当次入场列出班级和答卷状态，待审、退出、移出仍有记录但无过期关联", async () => {
  const { get, rosters, signups } = fixture();
  const response = await get("报名表");
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(response.headers.get("Content-Disposition")).toContain("attachment");
  const csv = await response.text();
  expect(csv).toContain('"姓名","状态","身份","入场时间","班级","报名答卷"');
  expect(csv).toContain('"体验二班","已提交"');
  expect(csv).toContain('"体验一班","未提交"');
  for (const status of ["待审批", "已退出", "已移出"]) expect(csv).toContain(status);
  expect(csv.split("\r\n")).toHaveLength(6);
  expect(csv).not.toMatch(/虚构创建者|@example|配对|[a-f0-9]{8}-[a-f0-9]{4}-/);
  expect(rosters.reconciliation).toHaveBeenCalledWith(actor);
  expect(signups.roster).toHaveBeenCalledWith({ event_id: eventId });
});

it("原成员页的名单保留原列、已报名口径和退出记录，同样经过服务端检查", async () => {
  const { get, rosters } = fixture();
  const response = await get("报名名单");
  expect(response.status).toBe(200);
  const csv = await response.text();
  expect(csv.split("\r\n")[0]).toBe('"昵称","状态","入场时间"');
  expect(csv).toContain("已报名");
  expect(csv).toContain("已退出");
  expect(csv).not.toMatch(/班级|答卷|评委|@example|虚构创建者/);
  expect(rosters.reconciliation).toHaveBeenCalledWith(actor);
});

it("同名、补签、缺勤、旧签到逐行核对，不按姓名或顺序猜班级，无关列不透出", async () => {
  const { get, identity } = fixture();
  const response = await get("签到 2");
  const [head, arrived, absent, previous] = (await response.text()).split("\r\n");
  expect(head).toBe('"姓名","签到时间","方式","到场状态","班级","报名答卷"');
  expect(arrived).toBe('"同名禾","11:05","管理员补签","已签到","体验二班","已提交"');
  expect(absent).toBe('"同名禾","","","未签到","体验一班","未提交"');
  expect(previous).toBe('"旧姓名","10:03","扫码","历史签到，入场待核实","",""');
  expect(identity.cards).not.toHaveBeenCalled();
  expect((await get("配对")).status).toBe(404);
});

it("普通成员、现场工作人员和已离场的人不能拉取明细，导出时被撤权也不能取回", async () => {
  const { get, signups, rosters } = fixture();
  signups.standing.mockResolvedValue({ standing: participant });
  expect((await get()).status).toBe(403);
  expect((await get("报名表")).status).toBe(403);
  signups.standing.mockResolvedValue({ standing: null });
  expect((await get("签到 2")).status).toBe(404);
  expect(rosters.reconciliation).not.toHaveBeenCalled();
  signups.standing.mockResolvedValueOnce({ standing: organizer });
  const response = await get("报名表");
  expect(response.status).toBe(404);
  expect(await response.text()).not.toContain("体验");
});

it("明细到期或服务中断时不降级到旧名单、未提交或错场数据，匿名汇总仍可看", async () => {
  const { get, rosters, summary } = fixture();
  rosters.reconciliation.mockRejectedValue(new AppError("gone", "名单已到期"));
  for (const name of ["报名名单", "报名表", "签到 2"]) expect((await get(name)).status).toBe(410);
  expect((await summary()).sections).toContainEqual(eventScore);
  rosters.reconciliation.mockRejectedValue(new Error("示例故障"));
  const response = await get("报名表");
  expect(response.status).toBe(503);
  expect(await response.text()).toContain("重试");
});

it("入场编号与签到行错位、重复或服务不可用时中止导出，不能拼成另一人的记录", async () => {
  const { get, checkin, activities } = fixture();
  checkin.admission_ids = [secondAdmission];
  expect((await get("签到 2")).status).toBe(503);
  checkin.admission_ids = [firstAdmission, firstAdmission, null];
  expect((await get("签到 2")).status).toBe(503);
  activities.report.mockRejectedValue(new Error("示例故障"));
  expect((await get("签到 2")).status).toBe(503);
});

it("CSV 对带前导空白、控制符和全角符号的公式也作文本处理，隐藏联系方式和内部编号", () => {
  const csv = toCsv({
    name: "报名表",
    columns: ["姓名"],
    rows: [
      ["  =1+1"],
      ["\n@示例"],
      ["\u200b＋1"],
      [left],
      ["victor@example.invalid"],
      ["18000000000"],
    ],
  });
  const rows = csv.split("\r\n");
  expect(rows.slice(1, 4).every((row) => row.startsWith("\"'"))).toBe(true);
  expect(csv).not.toContain(left);
  expect(csv).not.toMatch(/@example|18000000000/);
});

it("没开题时未填者留空，曾交过的仍按已提交处理", async () => {
  const { get, rosters } = fixture();
  rosters.reconciliation.mockResolvedValue({
    form_enabled: false,
    submitted: [secondAdmission],
    classes: [],
  });
  const response = await get("报名表");
  const csv = await response.text();
  expect(csv).not.toContain("未提交");
  expect(csv).toContain('"","已提交"');
  expect(csv.split("\r\n")[1]).toMatch(/,"",""$/);
});

it("签到读取后又更换入场编号，不把之前的班级和答卷拼到新一轮", async () => {
  const { get, signups } = fixture();
  signups.roster.mockResolvedValue({
    members: [
      { id: one, role: "member", admission_id: firstAdmission },
      { id: two, role: "member", admission_id: randomUUID() },
    ],
  });
  const lines = (await (await get("签到 2")).text()).split("\r\n");
  expect(lines[1]).toMatch(/,"",""$/);
  expect(lines[2]).toContain("体验一班");
});

it("只允许项目固定列，不带私密需要、关系网或链接里的身份凭据", async () => {
  const { get, activities } = fixture();
  activities.report.mockResolvedValue({
    sections: [],
    tables: [
      {
        name: "项目看板",
        columns: ["项目", "项目缺口", "需要", "链接", "关系网"],
        rows: [["纸桥", "绘图", "私人内容", "https://example.invalid/?user=" + one, "示例好友"]],
      },
    ],
  });
  const data = await (await get("项目看板")).text();
  expect(data).toContain("纸桥");
  expect(data).toContain("绘图");
  expect(data).not.toMatch(/私人内容|关系网|需要|示例好友|example.invalid/);
});

it("下载手录比赛保留得分和比分，原评委赛仍用平均分，不带参赛者账号", async () => {
  const { get, activities } = fixture();
  activities.report.mockResolvedValue({
    sections: [],
    tables: [
      {
        name: "比赛",
        columns: ["项目", "名次", "得分", "比分", "参赛账号"],
        rows: [["云杉", "1", "62", "62 比 57", one]],
      },
      {
        name: "比赛 2",
        columns: ["项目", "名次", "平均分", "投票人"],
        rows: [["夕阳", "1", "9.5", two]],
      },
    ],
  });
  const scores = await (await get("比赛")).text();
  expect(scores).toContain('"名次","项目","得分","比分"');
  expect(scores).toContain('"1","云杉","62","62 比 57"');
  expect(scores).not.toContain(one);
  const old = await (await get("比赛 2")).text();
  expect(old).toContain('"名次","项目","平均分"');
  expect(old).toContain('"1","夕阳","9.5"');
  expect(old).not.toContain(two);
});
