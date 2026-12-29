import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { session, stubEntry } from "./entry-fixture";

const user_id = randomUUID(),
  event_id = randomUUID(),
  id = randomUUID();
const recipient = { user_id, event_id };
const path = "/api/events/" + event_id + "/notifications";
const open = path + "/" + id + "/open";
const pending = "contact/availableIntroductions";
const result = "contact/notificationTarget";
const notice = { target_id: randomUUID(), version: 3, kind: "introduction" };
const empty = { items: [], next_cursor: null, unread_count: 0 };
const expired = { status: "expired", message: "这条通知的内容已失效，请回活动查看最新信息。" };
const authenticated = { "identity/authenticate": { user_id } };

it("分页按每批 500 项复核当前收件人，只认本批原编号和相同版本，不接收确认清单外的条目", async () => {
  const rows = Array.from({ length: 501 }, () => ({ ...notice, target_id: randomUUID() }));
  const targets = rows.map(({ target_id, version }) => ({ target_id, version }));
  let batch = 0;
  const { app, requests } = stubEntry({
    ...authenticated,
    "notify/targets": { targets: rows },
    [pending]: () => ({
      available: batch++ ? [] : [targets[0], { ...targets[1], version: 2 }, targets[500]],
    }),
    "notify/page": empty,
  });
  const cursor = randomUUID();
  const response = await app.request(path + "?limit=10&cursor=" + cursor, { headers: session });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toEqual(empty);
  expect(requests.get("notify/targets")).toEqual([recipient]);
  expect(requests.get(pending)).toEqual([
    { ...recipient, targets: targets.slice(0, 500) },
    { ...recipient, targets: targets.slice(500) },
  ]);
  expect(requests.has(result)).toBe(false);
  expect(requests.get("notify/page")).toEqual([
    { ...recipient, confirmed: [rows[0]], limit: 10, cursor },
  ]);
});

it.each([true, false])(
  "单条回应打开时重新问联系方式模块，仍须由通知模块最后复核，当前可用=%s",
  async (available) => {
    const answer = { ...notice, kind: "introduction_result" };
    const { app, requests } = stubEntry({
      ...authenticated,
      "notify/targets": { targets: [answer] },
      [result]: { available },
      "notify/open": expired,
    });
    const response = await app.request(open + "?confirmed=true", { headers: session });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual(expired);
    expect(requests.get("notify/targets")).toEqual([{ ...recipient, id }]);
    expect(requests.get(result)).toEqual([{ ...recipient, ...answer }]);
    expect(requests.has(pending)).toBe(false);
    expect(requests.get("notify/open")).toEqual([
      { ...recipient, id, confirmed: available ? [answer] : [] },
    ]);
  },
);

it("再次打开同一封申请要重新核验，撤回后不再沿用前一次凭据", async () => {
  const { target_id, version } = notice;
  const target = { ...notice, event_id };
  let active = true;
  const { app, requests } = stubEntry({
    ...authenticated,
    "notify/targets": { targets: [notice] },
    [pending]: () => ({ available: active ? [{ target_id, version }] : [] }),
    "notify/open": () => (active ? { status: "available", target } : expired),
  });
  const visit = async () => (await app.request(open, { headers: session })).json();
  expect(await visit()).toEqual({ status: "available", target });
  active = false;
  expect(await visit()).toEqual(expired);
  expect(requests.get("notify/open")).toEqual([
    { ...recipient, id, confirmed: [notice] },
    { ...recipient, id, confirmed: [] },
  ]);
});

it("名单、通知内容和浏览器自报的权限都不会混入核对请求", async () => {
  const { app, requests } = stubEntry({
    ...authenticated,
    "notify/targets": { targets: [] },
    "notify/open": { status: "forbidden", message: "请联系主办方。" },
  });
  expect((await app.request(path)).status).toBe(401);
  for (const query of ["?cursor=old", "?limit=51", "?confirmed=true", "?user_id=" + randomUUID()])
    expect((await app.request(path + query, { headers: session })).status).toBe(400);
  expect((await app.request(path + "/invalid/open", { headers: session })).status).toBe(404);
  expect(requests.has("notify/targets")).toBe(false);
  const response = await app.request(open, { headers: session });
  expect(await response.json()).toMatchObject({ status: "forbidden" });
  expect(requests.has(pending) || requests.has(result)).toBe(false);
  expect(requests.get("notify/open")).toEqual([{ ...recipient, id, confirmed: [] }]);
});

it("可用性复核失败不交付通知页面，也不把临时故障当作撤权", async () => {
  const { app, requests } = stubEntry({
    ...authenticated,
    "notify/targets": { targets: [notice] },
    [pending]: () => new Response(null, { status: 500 }),
  });
  const response = await app.request(path, { headers: session });
  expect(response.status).toBe(503);
  expect(await response.json()).toMatchObject({
    error: { message: "暂时无法确认通知状态，请稍后重试或回活动查看。" },
  });
  expect(requests.has("notify/page")).toBe(false);
});
