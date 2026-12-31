// node --import tsx --test --test-concurrency=1 apps/app/test/pages/creation-contract.mjs
// 只重放浏览器用的虚构读写。未注册的路径直接失败，不打开浏览器或发起网络请求。
import assert from "node:assert/strict";
import { test } from "node:test";
import { EMPTY_EVENT_INFO, EventCreate, PublishPreview, RosterOverview } from "@jiaoji/schema";
import { eventId, me, requestId } from "./fixtures.mjs";
import { attachSample, base, overview, roster } from "./enrollment-backend.mjs";
import { emptyRoster, publish, reserve } from "./creation-receipt.mjs";

const identity = { request_id: requestId, expected_user_id: me.id };
const address = "https://example.invalid/api";
function sample(rosterOnly) {
  const template_id = rosterOnly ? "academy" : "casual";
  const join_policy = rosterOnly ? "roster" : "open";
  const info = { ...EMPTY_EVENT_INFO, title: "河岸创作夜", time_pending: true, location: "线上" };
  const kind = rosterOnly ? "custom" : "casual";
  const event = EventCreate.parse({ ...identity, ...info, template_id, kind, join_policy });
  const preview = {
    ...identity,
    template_id,
    join_policy,
    info,
    registration: { form_version: 0, roster_receipt: rosterOnly ? eventId : null },
  };
  return { creation: { ...event, ...identity }, preview: PublishPreview.parse(preview) };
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

test("其他账号、错误的请求号、变更的预览和重复发布都不能通过", () => {
  const { creation, preview } = sample(false);
  assert.throws(() => reserve(creation, eventId));
  const draft = reserve(creation, me.id);
  for (const change of [
    { expected_user_id: eventId },
    { request_id: eventId },
    { info: { ...preview.info, title: "另一场活动" } },
    { registration: { ...preview.registration, form_version: 1 } },
  ])
    assert.throws(() => publish(draft, { ...preview, ...change }, creation));
  assert.throws(() => publish({ ...draft, is_owner: false }, preview, creation));
  assert.throws(() => publish(publish(draft, preview, creation), preview, creation));
});

test("导入名单后，预览必须带回当前名单凭据才能发布", async () => {
  const { creation, preview } = sample(true);
  const { request } = await replay();
  await request("POST", "/events", creation);
  const imported = await request("POST", roster + "/import", {
    methods: ["student"],
    admits: true,
    informed: true,
    initial_setup: identity,
    content: Buffer.from("姓名,手机,学号\r\n芦青,,RQ07").toString("base64"),
  });
  const current = RosterOverview.parse(await request("GET", roster));
  assert.equal(current.roster_receipt, imported.roster_receipt);
  assert.equal(current.entries[0].student_id, "RQ07");
  await assert.rejects(request("POST", base + "/publish", preview));
  preview.registration.roster_receipt = current.roster_receipt;
  const published = await request("POST", base + "/publish", preview);
  assert.equal(published.join_policy, "roster");
  assert.equal(published.status, "published");
});

test("三行名单逐项回读，保留学号和顺序，三人各有独立编号", async () => {
  const { creation } = sample(true);
  const { request } = await replay();
  await request("POST", "/events", creation);
  const csv = "姓名,手机,学号\r\n青禾,,RQ06\r\n芦青,,RQ07\r\n白芷,,RQ08";
  const imported = await request("POST", roster + "/import", {
    methods: ["student"],
    admits: true,
    informed: true,
    initial_setup: identity,
    content: Buffer.from(csv).toString("base64"),
  });
  const current = RosterOverview.parse(await request("GET", roster));
  assert.deepEqual(
    [imported.added, current.total, new Set(current.entries.map((row) => row.id)).size],
    [3, 3, 3],
  );
  assert.deepEqual(
    current.entries.map(({ name, student_id }) => [name, student_id]),
    [
      ["青禾", "RQ06"],
      ["芦青", "RQ07"],
      ["白芷", "RQ08"],
    ],
  );
});
