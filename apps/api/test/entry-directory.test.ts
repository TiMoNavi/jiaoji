import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { session, stubEntry } from "./entry-fixture";

const event_id = randomUUID(),
  user_id = randomUUID();
const path = "/api/invites/TEST88/people";
const members = "/api/events/" + event_id + "/members";
const people = ["bridge", "river", "orchard"].map((name) => ({
  user_id: randomUUID(),
  handle: name,
  display_name: name,
  role: "member",
  joined_at: null,
}));
const ids = people.map((person) => person.user_id);
const published = { ids: ids.slice(0, 2), public_ids: ids.slice(0, 1) };

function directory(insider: boolean, publication: unknown = published, visible = true) {
  return stubEntry({
    "identity/authenticate": { user_id },
    "signup/people": { insider, visible, total: 3, visibility: "public", items: people },
    "signup/members": {
      items: people.map((person) => ({ ...person, duties: [], state: "active" })),
    },
    "profile/publishedUserIds": publication,
  });
}

it.each([true, false])(
  "场内与场外实时区分发布和公开，均剔除名单内部编号，场内=%s",
  async (insider) => {
    const { app, requests } = directory(insider);
    const response = await app.request(path + "?insider=true", { headers: session });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(requests.get("signup/people")).toEqual([{ code: "TEST88", user_id }]);
    expect(requests.get("profile/publishedUserIds")).toEqual([{ ids }]);
    const body = (await response.json()) as { items: { has_profile: boolean }[] };
    expect(body).toMatchObject({ total: 3, visible: true, visibility: "public" });
    expect(JSON.stringify(body)).not.toMatch(/insider|user_id/);
    expect(body.items.map((row) => row.has_profile)).toEqual(
      insider ? [true, true, false] : [true],
    );
    expect(body.items[0]).toEqual({
      handle: "bridge",
      display_name: "bridge",
      role: "member",
      joined_at: null,
      has_profile: true,
    });
  },
);

it("匿名浏览仅凭明确公开的许可，未开放时也不向画像服务查询候选", async () => {
  const { app, requests } = directory(false);
  const response = await app.request(path + "?user_id=" + user_id);
  expect(requests.get("signup/people")).toEqual([{ code: "TEST88", user_id: null }]);
  expect(requests.has("identity/authenticate")).toBe(false);
  expect(JSON.stringify(await response.json())).not.toMatch(/river|orchard|user_id|insider/);
  const closed = directory(false, published, false);
  expect(await (await closed.app.request(path)).json()).toMatchObject({
    visible: false,
    items: [],
  });
  expect(closed.requests.has("profile/publishedUserIds")).toBe(false);
});

it("管理列表保留审批所需编号和原顺序，按所有已发布画像标记", async () => {
  const { app, requests } = directory(true);
  const response = await app.request(members, { headers: session });
  expect(requests.get("signup/members")).toEqual([{ user_id, event_id }]);
  expect(requests.get("profile/publishedUserIds")).toEqual([{ ids }]);
  expect(await response.json()).toEqual({
    items: people.map(({ user_id, display_name, role, joined_at }, index) => ({
      user_id,
      display_name,
      role,
      joined_at,
      state: "active",
      duties: [],
      has_profile: index < 2,
    })),
  });
});

it("画像服务读取失败时场外空、场内和管理名单无画像", async () => {
  const failure = () => new Response(null, { status: 500 });
  const outside = directory(false, failure);
  expect(await (await outside.app.request(path)).json()).toMatchObject({ items: [], total: 3 });
  const inside = directory(true, failure);
  for (const url of [path, members]) {
    const result = await inside.app.request(url, { headers: session });
    const body = (await result.json()) as { items: { has_profile: boolean }[] };
    expect(body.items.map((row) => row.has_profile)).toEqual([false, false, false]);
  }
});

it("未登录、活动号不合法或管理权失效时不读发布状态", async () => {
  const { app, requests } = stubEntry({
    "identity/authenticate": { user_id },
    "signup/members": () =>
      Response.json({ error: { code: "forbidden", message: "需要管理权限" } }, { status: 422 }),
  });
  expect((await app.request(members)).status).toBe(401);
  expect((await app.request("/api/events/missing/members", { headers: session })).status).toBe(404);
  expect((await app.request(members, { headers: session })).status).toBe(403);
  expect(requests.has("profile/publishedUserIds")).toBe(false);
});
