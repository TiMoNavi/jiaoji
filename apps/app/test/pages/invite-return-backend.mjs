import { createServer } from "node:http";
import { once } from "node:events";
import assert from "node:assert/strict";
import { apiPort, origin } from "./backend.mjs";
import { eventId, invite, date } from "./fixtures.mjs";

export const peoplePath = "/invites/MAP234/people";
export const internalName = "仅成员示例甲";
export const publicName = "已公开示例乙";
export const returnCookie = { name: "jiaoji_session", value: "example-return", url: origin };

// 特意把范围过宽的虚构名单交给浏览器，检查旧响应能否带出内部姓名。
export function people(visibility) {
  const member = { role: "member", handle: null, joined_at: date };
  return {
    visibility,
    visible: true,
    total: 2,
    items: [
      { ...member, display_name: internalName, has_profile: false },
      { ...member, display_name: publicName, has_profile: true },
    ],
  };
}

function invitation(state, visibility) {
  const active = state === "active";
  const viewer = {
    role: state ? "member" : null,
    duties: [],
    state,
    event_id: active ? eventId : null,
  };
  return { ...invite, viewer, people_visibility: visibility };
}

export async function startServer(fixture) {
  const api = new URL(process.env.API_ORIGIN ?? "http://127.0.0.1:" + apiPort);
  assert.equal(api.hostname, "127.0.0.1");
  const server = createServer((request, response) => {
    const found = new URL(request.url, origin).pathname === "/api/invites/MAP234";
    response.writeHead(found ? 200 : 404, { "Content-Type": "application/json" });
    const signed = request.headers.cookie?.split(/;\s*/).includes("jiaoji_session=example-return");
    const state = signed ? fixture.state : null;
    response.end(JSON.stringify(found ? invitation(state, fixture.visibility) : {}));
  });
  server.listen(Number(api.port), "127.0.0.1");
  await once(server, "listening");
  return server;
}

export function setViewer(test, state, visibility = "members") {
  test.fixture.state = state;
  test.fixture.visibility = visibility;
  test.data[peoplePath] = people(visibility);
  test.data["/invites/MAP234"] = invitation(state, visibility);
  const user = test.participant;
  const other = {
    ...user,
    id: "61b72cfb-8579-423d-a156-784381e0fb3b",
    code: "BRD567",
    title: "另一场活动",
  };
  const joined = [other];
  if (state === "active" || state === "pending") joined.push({ ...user, state });
  test.data["/events"] = { organized: [], joined };
  test.data["/invites/BRD567"] = {
    ...invite,
    code: "BRD567",
    info: { ...invite.info, title: other.title },
  };
}
