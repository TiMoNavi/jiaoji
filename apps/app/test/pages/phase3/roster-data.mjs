// 两份独立申请只凭编号处理。核对号供当面比对，整个用例不生成核验码或个人链接。
import assert from "node:assert/strict";
import {
  EventMember,
  EventPeople,
  PublicEvent,
  RosterApplication,
  RosterClaim,
  RosterClaimResult,
  RosterImport,
  RosterImported,
  RosterLookup,
  RosterOverview,
  RosterPreview,
} from "@jiaoji/schema";
import { managementCase } from "./management-fixtures.mjs";

const id = (number) => "470b8001-93df-4608-bfd2-" + String(number).padStart(12, "0");
const at = (minute) => "2031-09-16T01:" + String(minute).padStart(2, "0") + ":00.000Z";
const done = { status: 204 };
const names = ["阿竹", "小松", "溪桥", "千帆"];
export const duties = [
  ["admin", "管理员"],
  ["staff", "工作人员"],
  ["judge", "评委"],
  ["guest", "嘉宾"],
];

function application(number, claimant) {
  return RosterApplication.parse({
    id: id(80 + number),
    claimant,
    submitted_at: at(12 + number),
    reference: "0000-0000-000" + number,
  });
}

export const applications = [
  application(1, "七弦"),
  application(2, "初禾"),
  application(3, "初禾"),
];
const sample = [
  ["叶栖月", "DEMO-01", "纸桥一班", "嘉宾"],
  ["林知羽", "DEMO-02", "纸桥二班", "评委"],
];
const preview = RosterPreview.parse({
  columns: ["姓名", "学号", "课程小组", "角色"],
  sample,
  suggested: { 姓名: "name", 学号: "student_id", 角色: "duty" },
  total: sample.length,
});
export const file = {
  name: "纸桥课虚构名单.csv",
  mimeType: "text/csv",
  buffer: Buffer.from([preview.columns, ...sample].map((row) => row.join(",")).join("\r\n")),
};
const upload = { filename: file.name, content: file.buffer.toString("base64") };

function entry([name, student_id], index) {
  return {
    id: id(50 + index),
    name,
    student_id,
    phone_tail: null,
    duties: [index === 0 ? "guest" : "judge"],
    status: "unclaimed",
    claimant: null,
    applications: [],
  };
}

function member(display_name, index) {
  return EventMember.parse({
    user_id: id(index + 1),
    display_name,
    role: "member",
    has_profile: false,
    duties: [],
    state: "active",
    joined_at: at(index),
  });
}

function sync(state) {
  const { test, event, base, report, people, overview } = state;
  const total = people.filter((person) => person.state === "active").length;
  event.member_count = total;
  test.member["/api/events"].organized[0].member_count = total;
  test.member[report].sections[0].metrics[0].value = String(total);
  test.member[base + "/members"] = { items: people.map((person) => EventMember.parse(person)) };
  test.member[state.roster] = RosterOverview.parse(overview);
  test.member[state.invite + "/people"] = EventPeople.parse({
    visibility: "members",
    visible: false,
    items: [],
    total,
  });
  test.member["/api/roster/lookup"] = RosterLookup.parse({
    event_id: event.id,
    title: event.info.title,
    admits: overview.admits,
    methods: overview.methods,
  });
}

export async function rosterCase() {
  const { test, event, base, report } = await managementCase("academy");
  const invite = "/api/invites/" + event.code;
  const visitor = PublicEvent.parse({
    ...test.event.visitor,
    ...event,
    registration: "open",
    full: false,
  });
  test.member[invite] = visitor;
  test.guest[invite] = { ...visitor, viewer: null };
  test.member[base + "/roster/form/mine"] = { enabled: false, complete: true };
  const state = {
    test,
    event,
    base,
    report,
    invite,
    roster: base + "/roster",
    people: names.map(member),
    overview: { admits: true, entries: [], methods: [], total: 0, claimed: 0, awaiting: 0 },
    log: [],
  };
  sync(state);
  return state;
}

function importRoster(state, body) {
  const data = RosterImport.parse(body);
  assert.deepEqual(body, {
    ...upload,
    mapping: { ...preview.suggested, 课程小组: "class_name" },
    methods: ["student"],
    admits: false,
    informed: true,
  });
  assert.equal(state.overview.total, 0);
  const entries = sample.map(entry);
  Object.assign(state.overview, {
    entries,
    admits: data.admits,
    methods: data.methods,
    total: entries.length,
  });
  state.log.push("导入");
  return {
    json: RosterImported.parse({ added: entries.length, updated: 0, skipped: 0, issues: [] }),
  };
}

function claim(state, actor, body) {
  const { overview, event } = state;
  const index = actor === "prefill" ? 0 : 1;
  const row = overview.entries[index];
  assert.deepEqual(body, {
    invite_code: event.code,
    method: "student",
    student_id: row.student_id,
  });
  RosterClaim.parse(body);
  assert.equal(overview.admits, index === 1);
  const approved = row.status === "claimed";
  const applicant = applications[index * 2];
  if (!approved) {
    assert.equal(row.status, "unclaimed");
    row.applications = index === 0 ? [applicant] : applications.slice(1);
    row.status = "awaiting";
    overview.awaiting += row.applications.length;
  } else {
    assert.equal(row.claimant, applicant.claimant);
  }
  state.log.push(approved ? "查进度" : "申请");
  const prefill = { name: row.name, role: "", skills: [], interests: [], material: "" };
  return {
    json: RosterClaimResult.parse({
      state: approved ? "claimed" : "awaiting",
      event_id: event.id,
      admitted: approved && overview.admits,
      prefill: approved ? prefill : null,
      reference: approved ? undefined : applicant.reference,
    }),
  };
}

function review(state, suffix) {
  const { overview, people } = state;
  const row = overview.entries.find((entry) => entry.status === "awaiting");
  assert(row);
  const [current, ...remaining] = row.applications;
  const reject = remaining.length > 0;
  assert.equal(suffix, current.id + (reject ? "/reject" : "/approve"));
  row.applications = remaining;
  overview.awaiting--;
  if (!reject) {
    row.claimant = current.claimant;
    row.status = "claimed";
    overview.claimed++;
    if (overview.admits)
      people.push({ ...member(current.claimant, people.length), joined_at: at(18) });
  }
  state.log.push(reject ? "拒绝" : "确认");
  return done;
}

function editMember(state, path, method, body) {
  const index = state.people.findIndex(
    (person) => path === person.user_id || path === person.user_id + "/duties",
  );
  const person = state.people[index];
  assert(person && state.event.is_owner);
  if (method === "PUT") {
    assert.equal(path, person.user_id + "/duties");
    assert.equal(person.state, "active");
    assert.deepEqual(body, { duties: [duties[index][0]] });
    person.duties = body.duties;
    state.log.push(duties[index][1]);
  } else {
    assert.equal(method, "PATCH");
    assert.equal(path, person.user_id);
    assert.equal(index, 1);
    const remove = person.state === "active";
    assert.deepEqual(
      body,
      remove
        ? { action: "remove", undoable: true, expected_state: "active" }
        : { action: "approve", expected_state: "removed" },
    );
    person.state = remove ? "removed" : "active";
    person.joined_at = remove ? null : at(20);
    person.duties = [];
    state.log.push(remove ? "移出" : "放回");
  }
  return done;
}

function csv(state, url) {
  assert.equal(url.searchParams.get("table"), "报名名单");
  const rows = state.people.map((person) =>
    [person.display_name, "已报名", person.joined_at].join(","),
  );
  state.log.push("导出");
  return {
    contentType: "text/csv;charset=utf-8",
    body: "\uFEFF昵称,状态,入场时间\r\n" + rows.join("\r\n"),
  };
}

function write(state, actor, method, path, body) {
  const { roster, base } = state;
  if (actor === "prefill" || actor === "direct") {
    assert.equal(method + " " + path, "POST /api/roster/claim");
    return claim(state, actor, body);
  }
  assert.equal(actor, "owner");
  if (path.startsWith(base + "/members/"))
    return editMember(state, path.slice((base + "/members/").length), method, body);
  if (path === roster && method === "PATCH") {
    assert.deepEqual(body, { admits: true });
    state.overview.admits = body.admits;
    state.log.push("直接入场");
    return done;
  }
  assert.equal(method, "POST");
  if (path === roster + "/preview") {
    assert.deepEqual(body, upload);
    state.log.push("预览");
    return { json: preview };
  }
  if (path === roster + "/import") return importRoster(state, body);
  assert(path.startsWith(roster + "/entries/"));
  assert.equal(body, undefined);
  return review(state, path.slice((roster + "/entries/").length));
}

export function asAdministrator(state) {
  const { test, event, base } = state;
  event.is_owner = false;
  const summary = test.member["/api/events"].organized[0];
  test.member["/api/events"] = { organized: [], joined: [{ ...summary, role: "member" }] };
  Object.assign(test.member[base + "/activities"], { role: "member", participant: true });
}

export function rosterResponse(state, actor, method, url, body) {
  const path = url.pathname;
  if (method === "GET") {
    if (actor === "prefill" || actor === "direct") {
      assert(
        ![
          state.base,
          state.base + "/members",
          state.roster,
          state.report,
          state.report + "/export",
        ].includes(path),
      );
      if (path === "/api/events") return { json: { joined: [], organized: [] } };
    }
    if (path === state.report + "/export") return csv(state, url);
    if (path === "/api/roster/lookup") assert.equal(url.searchParams.get("code"), state.event.code);
    if (actor !== "owner" && (path === "/api/account/me" || path === "/api/me")) {
      const person =
        actor === "admin"
          ? state.people[0]
          : member(applications[actor === "direct" ? 2 : 0].claimant, actor === "direct" ? 4 : 5);
      return {
        json: { ...state.test.member[path], id: person.user_id, display_name: person.display_name },
      };
    }
    return null;
  }
  const response = write(state, actor, method, path, body);
  sync(state);
  return response;
}
