// node --import tsx --test --test-concurrency=1 apps/app/test/pages/creation-contract.mjs
// 只重放浏览器用的虚构读写。未注册的路径直接失败，不打开浏览器或发起网络请求。
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  EMPTY_EVENT_INFO,
  EventCreate,
  PublishPreview,
  RosterImport,
  RosterImported,
  RosterOverview,
  Uuid,
} from "@jiaoji/schema";
import { eventId, me, requestId } from "./fixtures.mjs";
import { attachSample, base, overview, roster } from "./enrollment-backend.mjs";
import { emptyRoster, publish, reserve } from "./creation-receipt.mjs";

const identity = { request_id: requestId, expected_user_id: me.id };
const address = "https://example.invalid/api";
function sample(rosterOnly, setup = identity) {
  const template_id = rosterOnly ? "academy" : "casual";
  const join_policy = rosterOnly ? "roster" : "open";
  const info = { ...EMPTY_EVENT_INFO, title: "河岸创作夜", time_pending: true, location: "线上" };
  const kind = rosterOnly ? "custom" : "casual";
  const event = EventCreate.parse({ ...setup, ...info, template_id, kind, join_policy });
  const creation = { ...event, ...setup };
  const preview = { ...setup, template_id, join_policy, info };
  if (rosterOnly) return { creation, preview };
  const registration = { form_version: 0, roster_receipt: null };
  return { creation, preview: PublishPreview.parse({ ...preview, registration }) };
}

async function replay() {
  let handler;
  const fixture = await attachSample({
    route: (_, route) => {
      handler = route;
    },
  });
  fixture.overview = overview(true, [], []);
  async function request(method, path, body) {
    const response = await handler({
      request: () => ({
        url: () => address + path,
        method: () => method,
        postData: () => !!body,
        postDataJSON: () => body,
      }),
      fulfill: (response) => response,
      fallback: () => assert.fail("未注册的虚构请求：" + path),
    });
    assert(response.status >= 200 && response.status < 300);
    return response.json;
  }
  return { fixture, request };
}

test("旧地址直接填表和新建共用创建、核对、发布回执", async () => {
  const { creation, preview } = sample(false);
  const { fixture, request } = await replay();
  const draft = await request("POST", "/events", creation);
  assert.equal(draft.status, "draft");
  assert.equal(draft.code, null);
  assert.deepEqual(await request("GET", roster), emptyRoster());
  assert.deepEqual(await request("GET", roster + "/form"), { form: null });
  const saved = await request("POST", base + "/publish", preview);
  assert(saved.code && saved.status === "published");
  assert.deepEqual(await request("GET", base), saved);
  assert.equal(fixture.sent.filter(({ req }) => req.startsWith("POST ")).length, 2);
});

test("重发有效预览返回原活动，首次和重试都核对账号、请求号及预览", () => {
  const { creation, preview } = sample(false);
  assert.throws(() => reserve(creation, eventId));
  const draft = reserve(creation, me.id);
  const published = { ...publish(draft, preview, creation), code: "MAP456" };
  assert.deepEqual(publish(published, preview, creation), published);
  for (const event of [draft, published]) {
    for (const change of [
      { expected_user_id: eventId },
      { request_id: eventId },
      { info: { ...preview.info, title: "另一场活动" } },
      { registration: { ...preview.registration, form_version: 1 } },
    ])
      assert.throws(() => publish(event, { ...preview, ...change }, creation));
    assert.throws(() => publish({ ...event, is_owner: false }, preview, creation));
  }
  assert.throws(() => publish({ ...draft, status: "cancelled" }, preview, creation));
});

function packet(csv = "姓名,手机,学号\r\n芦青,,RQ07", initial_setup = identity) {
  return RosterImport.strict().parse({
    filename: "名单.csv",
    mapping: { 姓名: "name", 手机: "phone", 学号: "student_id" },
    methods: ["student"],
    admits: true,
    informed: true,
    initial_setup,
    content: Buffer.from(csv).toString("base64"),
  });
}

async function rosterDraft(setup = identity) {
  const { creation, preview } = sample(true, setup);
  const { fixture, request } = await replay();
  const draft = await request("POST", "/events", creation);
  const read = async () => RosterOverview.strict().parse(await request("GET", roster));
  const write = async (body = packet(undefined, setup)) => {
    const response = await request("POST", roster + "/import", body);
    return RosterImported.strict().parse(response);
  };
  const release = (registration) =>
    request("POST", base + "/publish", { ...preview, registration });
  return { fixture, request, creation, draft, read, write, release };
}

test("导入缺文件名、列对应、告知确认或多出未声明字段，均拒绝且不写名单", async () => {
  const { write, read } = await rosterDraft();
  for (const field of ["filename", "mapping", "informed", "content", "methods"]) {
    const body = packet();
    delete body[field];
    await assert.rejects(write(body), { name: "ZodError" });
  }
  await assert.rejects(write({ ...packet(), roster_receipt: requestId }), { name: "ZodError" });
  await assert.rejects(write({ ...packet(), informed: false }), { name: "ZodError" });
  for (const initial_setup of [{ expected_user_id: me.id }, { request_id: requestId }])
    await assert.rejects(write({ ...packet(), initial_setup }), { name: "ZodError" });
  assert.deepEqual(await read(), emptyRoster());
});

test("只允许创建者向原草稿首写一次，重放不替换名单或回执", async () => {
  const { write, read, request, creation, draft, release } = await rosterDraft();
  for (const change of [{ request_id: eventId }, { expected_user_id: eventId }])
    await assert.rejects(write({ ...packet(), initial_setup: { ...identity, ...change } }), {
      code: "ERR_ASSERTION",
    });
  assert.deepEqual(await read(), emptyRoster());
  const { roster_receipt } = await write();
  const current = await read();
  assert.equal(Object.hasOwn(current, "roster_receipt"), false);
  assert.equal(current.entries[0].student_id, "RQ07");
  assert.deepEqual(await request("POST", "/events", creation), draft);
  await assert.rejects(write(), { code: "ERR_ASSERTION" });
  assert.deepEqual(await read(), current);
  const published = await release({ form_version: 0, roster_receipt });
  assert.deepEqual(await request("POST", "/events", creation), published);
  await assert.rejects(write(), { code: "ERR_ASSERTION" });
  assert.deepEqual(await read(), { ...current, roster_receipt });
});

test("导入响应单独生成回执，发布不能遗漏或拿请求号、另一份导入回执代替", async () => {
  const { read, write, release, request } = await rosterDraft();
  const imported = await write();
  const receipt = Uuid.parse(imported.roster_receipt);
  const anotherDraft = await rosterDraft({ ...identity, request_id: randomUUID() });
  await assert.rejects(anotherDraft.write(packet()), { code: "ERR_ASSERTION" });
  const other = await anotherDraft.write();
  assert.notEqual(receipt, requestId);
  assert.notEqual(receipt, other.roster_receipt);
  assert.equal(Object.hasOwn(await read(), "roster_receipt"), false);
  await assert.rejects(release({ form_version: 0 }), { name: "ZodError" });
  await assert.rejects(release({ form_version: 0, roster_receipt: null }), { name: "ZodError" });
  for (const roster_receipt of [requestId, eventId, other.roster_receipt])
    await assert.rejects(release({ form_version: 0, roster_receipt }), { code: "ERR_ASSERTION" });
  assert.equal((await request("GET", base)).status, "draft");
  assert.equal(Object.hasOwn(await read(), "roster_receipt"), false);
  const published = await release({ form_version: 0, roster_receipt: receipt });
  assert.equal(published.join_policy, "roster");
  assert.equal(published.status, "published");
  await assert.rejects(release({ form_version: 0, roster_receipt: other.roster_receipt }), {
    code: "ERR_ASSERTION",
  });
  assert.deepEqual(await release({ form_version: 0, roster_receipt: receipt }), published);
  assert.equal((await read()).roster_receipt, receipt);
});

test("发布后仅原创建者能读回执，改过名单设置后原回执失效", async () => {
  const { read, write, release, request, fixture } = await rosterDraft();
  const { roster_receipt } = await write();
  await release({ form_version: 0, roster_receipt });
  fixture.event.is_owner = false;
  assert.equal(Object.hasOwn(await read(), "roster_receipt"), false);
  fixture.event.is_owner = true;
  fixture.event.status = "cancelled";
  assert.equal(Object.hasOwn(await read(), "roster_receipt"), false);
  fixture.event.status = "published";
  assert.equal((await read()).roster_receipt, roster_receipt);
  await request("PATCH", roster, { admits: true });
  assert.equal(Object.hasOwn(await read(), "roster_receipt"), false);
  await assert.rejects(release({ form_version: 0, roster_receipt }), { code: "ERR_ASSERTION" });
});

test("三行名单回读按学号核对姓名，三人各有独立编号", async () => {
  const { write, read } = await rosterDraft();
  const csv = "姓名,手机,学号\r\n青禾,,RQ06\r\n芦青,,RQ07\r\n白芷,,RQ08";
  const imported = await write(packet(csv));
  const current = await read();
  assert.deepEqual(
    [
      imported.added,
      current.total,
      current.entries.length,
      new Set(current.entries.map((row) => row.id)).size,
    ],
    [3, 3, 3, 3],
  );
  assert.deepEqual(
    Object.fromEntries(current.entries.map(({ name, student_id }) => [student_id, name])),
    { RQ06: "青禾", RQ07: "芦青", RQ08: "白芷" },
  );
});
