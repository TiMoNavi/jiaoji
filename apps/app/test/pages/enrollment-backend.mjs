// 和登录回跳轮流占用本机虚构接口。第二组端口供独立工作树使用。
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { tsImport } from "tsx/esm/api";
import { apiPort, origin } from "./backend.mjs";
import { eventId, invite, owned, me } from "./fixtures.mjs";
import { emptyRoster, reserve, publish } from "./creation-receipt.mjs";

const { RosterImport } = await tsImport("@jiaoji/schema", import.meta.url);

export const base = "/events/" + eventId;
export const roster = base + "/roster";
export const pagePath = "/organizer/" + eventId;
export const invitation = "/e/" + invite.code;
export const join = "/invites/" + invite.code + "/join";
const row = {
  id: "47b2dac0-3f71-404e-b79a-f1673575f280",
  name: "芦青",
  student_id: "RQ07",
  phone_tail: null,
  duties: ["guest"],
  claimant: null,
  status: "unclaimed",
};
export const sample = {
  name: "河岸名单.csv",
  mimeType: "text/csv",
  buffer: Buffer.from("姓名,学号,角色\n芦青,RQ07,嘉宾"),
};
const preview = {
  columns: ["姓名", "学号", "角色"],
  sample: [["芦青", "RQ07", "嘉宾"]],
  suggested: { 姓名: "name", 学号: "student_id", 角色: "duty" },
  total: 1,
};
export const prefill = {
  name: row.name,
  role: "策展人",
  skills: [],
  interests: [],
  material: "画河道图",
};

export function overview(admits = true, entries = [row], methods = ["student_code"]) {
  return { admits, entries, methods, total: entries.length, claimed: 0, awaiting: 0 };
}

export function standing(state) {
  return { role: "member", duties: [], state, event_id: state === "active" ? eventId : null };
}

function createSample() {
  return {
    event: { ...owned, pending_count: 0 },
    invite: { ...invite },
    overview: overview(),
    rosterState: "claimed",
    admitted: false,
    fail: new Set(),
    sent: [],
  };
}

export async function inviteApi(fixture) {
  const server = createServer((req, res) => {
    const ok = req.method === "GET" && req.url === "/api/invites/" + invite.code;
    res.writeHead(ok ? 200 : 404, { "Content-Type": "application/json" });
    res.end(JSON.stringify(ok ? fixture.invite : {}));
  });
  server.listen(apiPort, "127.0.0.1");
  await once(server, "listening");
  return server;
}

function applyEdit(event, values) {
  const info = { ...event.info };
  for (const [name, value] of Object.entries(values)) {
    if (name in info) info[name] = value;
    else event[name] = value;
  }
  return { ...event, info };
}

// 每份样例只建一场。同号重试取回原场次，不能把已发布的活动重置成草稿。
function reserveEvent(fixture, body) {
  const draft = reserve(body, me.id);
  if (fixture.creation) {
    assert.equal(body.request_id, fixture.creation.request_id);
    assert.equal(body.template_id, fixture.creation.template_id);
    return fixture.event;
  }
  fixture.creation = body;
  fixture.event = draft;
  return draft;
}

// 只重放发布页的三列虚构名单。和管理页一样，未认领的行按姓名展示。
function pastedEntries({ content, mapping }) {
  const [header, ...lines] = Buffer.from(content, "base64").toString().split("\r\n");
  assert.equal(header, "姓名,手机,学号");
  assert.deepEqual(mapping, { 姓名: "name", 手机: "phone", 学号: "student_id" });
  assert(lines.length);
  const entries = lines.map((line) => {
    const [name, phone, student] = line.split(",");
    assert(name && (phone || student));
    return {
      ...row,
      id: randomUUID(),
      duties: [],
      name,
      phone_tail: phone.slice(-4) || null,
      student_id: student || null,
    };
  });
  return entries.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
}

function firstImport(fixture, input) {
  const { event, creation, overview } = fixture;
  assert.equal(event.status, "draft");
  assert.equal(event.join_policy, "roster");
  assert(event.is_owner && creation);
  assert.deepEqual(input.initial_setup, {
    expected_user_id: me.id,
    request_id: creation.request_id,
  });
  assert(!fixture.rosterReceipt);
  assert.deepEqual(overview, emptyRoster());
  assert(input.admits !== false);
  assert(input.methods.every((method) => method === "student" || method === "phone"));
  return pastedEntries(input);
}

function importRoster(fixture, body) {
  const input = RosterImport.strict().parse(body);
  const entries = input.initial_setup ? firstImport(fixture, input) : [row];
  fixture.overview = overview(input.admits ?? fixture.overview.admits, entries, input.methods);
  fixture.rosterReceipt = input.initial_setup ? randomUUID() : undefined;
  const counts = { added: entries.length, updated: 0, skipped: 0, issues: [] };
  return fixture.rosterReceipt ? { ...counts, roster_receipt: fixture.rosterReceipt } : counts;
}

function readRoster({ event, overview, rosterReceipt }) {
  if (
    event.status === "published" &&
    event.join_policy === "roster" &&
    event.is_owner &&
    rosterReceipt
  )
    return { ...overview, roster_receipt: rosterReceipt };
  return overview;
}

function management(fixture, req, body) {
  switch (req) {
    case "POST /events":
      return reserveEvent(fixture, body);
    case "GET " + base:
      return fixture.event;
    case "PATCH " + base:
      fixture.event = applyEdit(fixture.event, body);
      return fixture.event;
    case "POST " + base + "/publish":
      if (body)
        fixture.event = publish(fixture.event, body, fixture.creation, fixture.rosterReceipt);
      else Object.assign(fixture.event, { status: "published", code: invite.code });
      return fixture.event;
    case "GET " + roster + "/form":
      return { form: null };
    case "GET " + roster:
      return readRoster(fixture);
    case "POST " + roster + "/preview":
      return preview;
    case "POST " + roster + "/import":
      return importRoster(fixture, body);
    case "PATCH " + roster:
      fixture.overview = { ...fixture.overview, admits: body.admits };
      fixture.rosterReceipt = undefined;
      return null;
  }
}

function participation(fixture, req) {
  const { methods, admits } = fixture.overview;
  switch (req) {
    case "GET " + roster + "/form/mine":
      return { enabled: false, complete: true };
    case "GET /roster/lookup":
      return { event_id: eventId, title: invite.info.title, methods, admits };
    case "POST /roster/claim": {
      const state = fixture.rosterState;
      const admitted = state === "claimed" && fixture.admitted;
      if (admitted) fixture.invite.viewer = standing("active");
      return { event_id: eventId, state, admitted, prefill: state === "claimed" ? prefill : null };
    }
    case "PUT " + roster + "/mine":
      return null;
    case "POST " + join: {
      const state = fixture.invite.join_policy === "open" ? "active" : "pending";
      fixture.invite.viewer = standing(state);
      return { state };
    }
  }
}

export async function attachSample(page) {
  const fixture = createSample();
  await page.route(origin + "/api/**", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const req = request.method() + " " + url.pathname.slice(4);
    const body = request.postData() ? request.postDataJSON() : null;
    if (fixture.fail.has(req)) {
      fixture.sent.push({ req, body });
      return route.fulfill({
        status: req === "POST /events" ? 503 : 409,
        json: {
          error: {
            code: req === "POST /events" ? "unavailable" : "conflict",
            message: "示例保存失败，请重试",
          },
        },
      });
    }
    const json = management(fixture, req, body);
    const result = json === undefined ? participation(fixture, req) : json;
    if (result === undefined) return route.fallback();
    fixture.sent.push({ req, body, response: result });
    return result === null
      ? route.fulfill({ status: 204 })
      : route.fulfill({ status: req === "POST /events" ? 201 : 200, json: result });
  });
  return fixture;
}
