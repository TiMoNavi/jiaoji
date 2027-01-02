// node --test --test-concurrency=1 scripts/e2e/registration.test.mjs
// 不起网关，不读配置。只回放虚构响应，失败时不能打印答卷、凭据或身份。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { Server } from "node:http";
import { createMockOidcHandler, startMockOidc } from "./mock-oidc.mjs";
import { answerAccess, reenter } from "./registration-roles.mjs";
import { registrationClaims, phoneLogin, emailLogin } from "./registration-identities.mjs";
import { send } from "./registration-client.mjs";
import { answers, mine, confirmSuggestion, submit } from "./registration-forms.mjs";
import { wrongProof, heldProof } from "./registration-roster.mjs";

const id = randomUUID();
const event = { id, path: "/api/events/" + id, code: randomUUID() };
const body = { method: "link", secret: randomUUID() };
const sample = "星轨工坊";
const prefill = [{ question_id: "badge", value: sample }];

function actor(...responses) {
  const calls = [];
  return {
    calls,
    id: randomUUID(),
    async request(path, options) {
      calls.push({ path, ...options });
      const [status, data] = responses.shift() ?? [];
      return { status, data };
    },
  };
}

test("只有两个虚构账号新增已核验渠道，互不交叉", () => {
  const phone = registrationClaims(phoneLogin);
  const email = registrationClaims(emailLogin);
  assert.ok(phone.phone_number_verified && phone.phone_number && !phone.email);
  assert.ok(email.email_verified && email.email && !email.phone_number);
  assert.deepEqual(registrationClaims("alice"), {});
  assert.deepEqual(registrationClaims("someone-else"), {});
});

test("异常和状态不符都不输出请求、响应、凭据或身份", async () => {
  const text = randomUUID();
  const path = "/api/invites/" + event.code + "/join?user_id=" + text;
  const failed = actor([400, { error: { code: text, message: text }, cookie: text }]);
  const interrupted = {
    request: async () => {
      throw new Error(text);
    },
  };
  for (const person of [failed, interrupted]) {
    await assert.rejects(send(person, path, "POST", 200, body), (error) =>
      [text, event.code, body.secret].every((value) => !error.message.includes(value)),
    );
  }
});

test("只能带当前邀请读和写本人表单，答卷版本、提交编号保持不变", async () => {
  const person = actor([200, { enabled: true }], [200, { replayed: false }]);
  await mine(event, person);
  const sheet = { version: 3, answers: answers(), submission_id: randomUUID() };
  await submit(event, person, sheet);
  const [read, write] = person.calls;
  assert.ok(read.path === event.path + "/roster/form/mine" && read.method === "GET");
  assert.ok(read.inviteCode === event.code && write.inviteCode === event.code);
  assert.ok(write.path === read.path + "/submit" && write.method === "POST");
  assert.ok(write.body.version === 3 && write.body.submission_id === sheet.submission_id);
});

test("错码和缺答卷不能混用，拒绝错码带资料及其他 409 冒充临时授权", async () => {
  const missed = { state: "not_found", prefill: null, admitted: false, event_id: event.id };
  await wrongProof(event, actor([200, missed]), body);
  await assert.rejects(wrongProof(event, actor([200, { ...missed, prefill }]), body));
  await assert.rejects(wrongProof(event, actor([200, { ...missed, admitted: true }]), body));
  const conflict = { code: "conflict", details: { registration_required: true } };
  await heldProof(event, actor([409, { error: conflict }]), body);
  await assert.rejects(heldProof(event, actor([409, { error: { code: "conflict" } }]), body));
});

test("本人确认预填，用同一提交号重试，核验凭据不进入报名请求", async () => {
  const view = { enabled: true, complete: false, form: { version: 1 }, sheet: null, prefill };
  const person = actor(
    [200, view],
    [422, { error: { code: "validation_failed" } }],
    [200, { replayed: false }],
  );
  await confirmSuggestion(event, person, sample);
  const [, first, second] = person.calls;
  assert.ok(!first.body.confirm_prefill && second.body.confirm_prefill);
  assert.ok(second.body.submission_id === first.body.submission_id);
  assert.ok(!("secret" in second.body) && !("invite_code" in second.body));
});

function verifyReaders(listStatus, singleStatus) {
  const staff = actor([listStatus, {}], [singleStatus, {}]);
  const guest = actor([403, {}]);
  const admin = actor();
  const items = [admin, staff, guest].map(({ id }) => ({ user_id: id, answers: answers() }));
  let read = 0;
  admin.request = async () => ({ status: 200, data: { items: read++ ? items.slice(-1) : items } });
  return answerAccess(event, admin, staff, guest);
}

test("管理员可看正式答卷，工作人员即便只查看一个申请人也应被挡住", async () => {
  await verifyReaders(403, 403);
  await assert.rejects(verifyReaders(200, 403), /GET answers/);
  await assert.rejects(verifyReaders(403, 200), /GET answers/);
});

async function restore(duties, status) {
  const person = actor([404], [403], [403], [200], [status]);
  const listing = (state, duties) => [
    200,
    { items: [{ state, duties, user_id: person.id, role: "member" }] },
  ];
  const host = actor([204], listing("removed", []), [204], listing("active", duties));
  const contest = { path: event.path + "/activities/" + randomUUID(), score: {} };
  await reenter({ ...event, host }, person, contest);
  const [remove, , approve] = host.calls;
  assert.ok(remove.body.action === "remove" && approve.body.action === "approve");
  assert.ok(person.calls.at(-1).body.action === "score");
}

test("移出再入场，旧职责与旧比赛的评分资格分别检查", async () => {
  await restore([], 403);
  await assert.rejects(restore(["judge"], 403), /职责/);
  await assert.rejects(restore([], 200), /POST actions/);
});

const mockSettings = {
  issuer: "http://localhost:12345/oidc",
  clientId: "registration-test",
  redirectUri: "http://localhost:23456/callback?local=1",
};

async function localRequest(handler, url, { body, authorization } = {}) {
  const response = {};
  await handler(
    {
      method: body ? "POST" : "GET",
      url,
      headers: { authorization },
      async *[Symbol.asyncIterator]() {
        if (body) yield body.toString();
      },
    },
    {
      writeHead(status, headers) {
        Object.assign(response, { status, headers });
      },
      end(text) {
        response.data =
          response.headers["Content-Type"] === "application/json" ? JSON.parse(text) : text;
      },
    },
  );
  return response;
}

function query(loginHint, verifier) {
  return new URLSearchParams({
    client_id: mockSettings.clientId,
    redirect_uri: mockSettings.redirectUri,
    state: randomUUID(),
    nonce: randomUUID(),
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    ...(loginHint ? { login_hint: loginHint } : {}),
  });
}

test("正式环境拒绝启动本机假登录，不监听端口", async (t) => {
  const original = process.env.NODE_ENV;
  t.after(() => {
    if (original === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = original;
  });
  process.env.NODE_ENV = "production";
  const listen = t.mock.method(Server.prototype, "listen", () => assert.fail("不应监听端口"));
  const reason = /假登录服务不能用于生产环境/;
  assert.throws(() => createMockOidcHandler(mockSettings), reason);
  await assert.rejects(async () => startMockOidc({ ...mockSettings, port: 0 }), reason);
  assert.equal(listen.mock.callCount(), 0);
});

test("假登录保留发现地址、原有手动登录选择和回调参数", async () => {
  const handler = createMockOidcHandler(mockSettings);
  const meta = await localRequest(handler, "/oidc/.well-known/openid-configuration");
  assert.ok(meta.status === 200 && meta.data.userinfo_endpoint === mockSettings.issuer + "/me");
  assert.ok(meta.data.authorization_endpoint === mockSettings.issuer + "/auth");
  assert.ok(meta.data.token_endpoint === mockSettings.issuer + "/token");
  const options = query(undefined, randomUUID());
  const choices = await localRequest(handler, "/oidc/auth?" + options);
  assert.ok(choices.status === 200 && choices.data.includes("login_hint=alice"));
  assert.ok(choices.data.includes("login_hint=bob") && choices.data.includes(options.get("state")));
  options.set("redirect_uri", "http://localhost:23456/other");
  const invalid = await localRequest(handler, "/oidc/auth?" + options);
  assert.ok(invalid.status === 400);
});

async function localLogin(handler, loginHint) {
  const verifier = randomUUID() + randomUUID();
  const options = query(loginHint, verifier);
  const redirect = await localRequest(handler, "/oidc/auth?" + options);
  assert.ok(redirect.status === 302);
  const callback = new URL(redirect.headers.Location);
  assert.ok(callback.origin + callback.pathname === "http://localhost:23456/callback");
  assert.ok(callback.searchParams.get("local") === "1");
  assert.ok(callback.searchParams.get("state") === options.get("state"));
  const body = new URLSearchParams({
    code: callback.searchParams.get("code"),
    code_verifier: verifier,
  });
  const exchange = await localRequest(handler, "/oidc/token", { body });
  assert.ok(exchange.status === 200 && exchange.data.id_token && exchange.data.access_token);
  const authorization = "Bearer " + exchange.data.access_token;
  const info = await localRequest(handler, "/oidc/me", { authorization });
  assert.ok(info.status === 200 && info.data.sub === loginHint);
  return info.data;
}

test("不监听端口，假登录返回各自验证渠道，既有虚构账号不受影响", async () => {
  const handler = createMockOidcHandler(mockSettings);
  const phone = await localLogin(handler, phoneLogin);
  const email = await localLogin(handler, emailLogin);
  const existing = await localLogin(handler, "alice");
  assert.ok(phone.phone_number === registrationClaims(phoneLogin).phone_number);
  assert.ok(phone.phone_number_verified === true && !phone.email);
  assert.ok(email.email === registrationClaims(emailLogin).email);
  assert.ok(email.email_verified === true && !email.phone_number);
  assert.ok(Object.keys(existing).length === 1);
});
