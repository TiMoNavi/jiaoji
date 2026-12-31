// 和登录回跳轮流占用本机虚构接口。第二组端口供独立工作树使用。
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { apiPort, origin } from "./backend.mjs";
import { eventId, invite, owned, me, requestId } from "./fixtures.mjs";
import { reserve, publish } from "./creation-receipt.mjs";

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

// 只重放发布页生成的三列虚构名单，保留每一行供发布前后核对。
function pastedEntries(content) {
  const [, ...lines] = Buffer.from(content, "base64").toString().split("\r\n");
  return lines.map((line) => {
    const [name, phone, student] = line.split(",");
    return {
      ...row,
      id: randomUUID(),
      duties: [],
      name,
      phone_tail: phone.slice(-4) || null,
      student_id: student || null,
    };
  });
}

function management(fixture, req, body) {
  switch (req) {
    case "POST /events":
      fixture.creation = body;
      fixture.event = reserve(body, me.id);
      return fixture.event;
    case "GET " + base:
      return fixture.event;
    case "PATCH " + base:
      fixture.event = applyEdit(fixture.event, body);
      return fixture.event;
    case "POST " + base + "/publish":
      if (body)
        fixture.event = publish(
          fixture.event,
          body,
          fixture.creation,
          fixture.overview.roster_receipt,
        );
      else Object.assign(fixture.event, { status: "published", code: invite.code });
      return fixture.event;
    case "GET " + roster + "/form":
      return { form: null };
    case "GET " + roster:
      return fixture.overview;
    case "POST " + roster + "/preview":
      return preview;
    case "POST " + roster + "/import": {
      const initial = !!body.initial_setup;
      const entries = initial ? pastedEntries(body.content) : [row];
      const proof = initial ? { roster_receipt: requestId } : {};
      fixture.overview = { ...overview(body.admits, entries, body.methods), ...proof };
      return { ...proof, added: entries.length, updated: 0, skipped: 0, issues: [] };
    }
    case "PATCH " + roster:
      fixture.overview.admits = body.admits;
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
    fixture.sent.push({ req, body });
    return result === null
      ? route.fulfill({ status: 204 })
      : route.fulfill({ status: req === "POST /events" ? 201 : 200, json: result });
  });
  return fixture;
}
