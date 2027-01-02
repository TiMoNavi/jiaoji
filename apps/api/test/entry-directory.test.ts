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
const revision = "a".repeat(64);
const roster = people.map((person) => ({ ...person, duties: [], state: "active" }));
const manager = { role: "organizer", participant: true, onsite: true };
const reads = (viewer: string | null) => [
  { code: "TEST88", user_id: viewer },
  { code: "TEST88", user_id: viewer, scope_only: true },
];

function directory(insider: boolean, publication: unknown = published, visible = true) {
  const scope = { insider, visible, visibility: "public", scope_revision: revision };
  return stubEntry({
    "identity/authenticate": { user_id },
    "signup/people": ({ scope_only }: { scope_only?: true }) =>
      scope_only ? { ...scope, total: 0, items: [] } : { ...scope, total: 3, items: people },
    "signup/members": { items: roster },
    "signup/standing": { standing: manager },
    "profile/publishedUserIds": publication,
  });
}

it.each([true, false])(
  "场内与场外实时区分发布和公开，均剔除名单内部编号，场内=%s",
  async (insider) => {
    const { app, requests } = directory(insider);
    const response = await app.request(path + "?insider=true&scope_only=true&scope_revision=bad", {
      headers: session,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(requests.get("signup/people")).toEqual(reads(user_id));
    expect(requests.get("profile/publishedUserIds")).toEqual([{ ids }]);
    const body = (await response.json()) as { items: { has_profile: boolean }[] };
    expect(body).toMatchObject({ total: 3, visible: true, visibility: "public" });
    expect(JSON.stringify(body)).not.toMatch(/insider|user_id|scope_|admission/);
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
  expect(requests.get("signup/people")).toEqual(reads(null));
  expect(requests.has("identity/authenticate")).toBe(false);
  expect(JSON.stringify(await response.json())).not.toMatch(/river|orchard|user_id|insider|scope_/);
  const closed = directory(false, published, false);
  expect(await (await closed.app.request(path)).json()).toMatchObject({
    visible: false,
    items: [],
  });
  expect(closed.requests.has("profile/publishedUserIds")).toBe(false);
  expect(closed.requests.get("signup/people")).toHaveLength(1);
});

it("管理列表保留审批所需编号和原顺序，按所有已发布画像标记", async () => {
  const { app, requests } = directory(true);
  const response = await app.request(members, { headers: session });
  expect(requests.get("signup/members")).toEqual([{ user_id, event_id }]);
  expect(requests.get("signup/standing")).toEqual([{ user_id, event_id }]);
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
  expect(outside.requests.get("signup/people")).toEqual(reads(null));
  expect(inside.requests.get("signup/people")).toEqual(reads(user_id));
  expect(inside.requests.get("signup/standing")).toEqual([{ event_id, user_id }]);
});

it("名单开放但没有候选时，不读画像，也不重复调用报名服务", async () => {
  const empty = { visible: true, visibility: "public", total: 0, items: [] };
  const { app, requests } = stubEntry({
    "identity/authenticate": { user_id },
    "signup/people": { ...empty, insider: false },
    "signup/members": { items: [] },
  });
  expect(await (await app.request(path)).json()).toEqual(empty);
  expect(await (await app.request(members, { headers: session })).json()).toEqual({ items: [] });
  expect(requests.get("signup/people")).toHaveLength(1);
  expect(requests.get("signup/members")).toHaveLength(1);
  expect(requests.has("profile/publishedUserIds")).toBe(false);
  expect(requests.has("signup/standing")).toBe(false);
});

it.each([
  ["重新入场", revision, { scope_revision: "b".repeat(64) }],
  ["退场", revision, { insider: false }],
  ["权限收窄", revision, { visibility: "members" }],
  ["关闭名单", revision, { visible: false }],
  ["缺少复查摘要", revision, { scope_revision: undefined }],
  ["缺少初始摘要", undefined, {}],
  ["两次都没有摘要", undefined, { scope_revision: undefined }],
  ["取消活动", revision, null],
] as const)("核对画像期间%s，不把之前的候选发给访问者", async (_, first, change) => {
  const scope = { visible: true, insider: true, visibility: "public", scope_revision: revision };
  let checked = false;
  const { app, requests } = stubEntry({
    "identity/authenticate": { user_id },
    "signup/people": ({ scope_only }: { scope_only?: true }) => {
      if (!scope_only) return { ...scope, scope_revision: first, items: people, total: 3 };
      if (checked && !change)
        return Response.json(
          { error: { code: "not_found", message: "活动不存在" } },
          { status: 422 },
        );
      return { ...scope, ...(checked && change), items: [], total: 0 };
    },
    "profile/publishedUserIds": () => {
      checked = true;
      return change ? published : new Response(null, { status: 500 });
    },
  });
  const response = await app.request(path, { headers: session });
  expect(response.status).toBe(404);
  expect(await response.text()).not.toMatch(/bridge|river|orchard|scope_|user_id/);
  expect(requests.get("signup/people")).toEqual(reads(user_id));
  expect(requests.get("profile/publishedUserIds")).toEqual([{ ids }]);
});

it.each([null, { ...manager, role: "member" }])(
  "核对画像时取消活动或撤销管理员，不能交付管理名单，最新身份=%j",
  async (standing) => {
    let checked = false;
    const { app, requests } = stubEntry({
      "identity/authenticate": { user_id },
      "signup/members": { items: roster },
      "profile/publishedUserIds": () => {
        checked = true;
        return standing ? published : new Response(null, { status: 500 });
      },
      "signup/standing": () => ({ standing: checked ? standing : manager }),
    });
    const response = await app.request(members, { headers: session });
    expect(response.status).toBe(404);
    expect(await response.text()).not.toMatch(/bridge|river|orchard|user_id/);
    expect(requests.get("signup/members")).toEqual([{ user_id, event_id }]);
    expect(requests.get("signup/standing")).toEqual([{ user_id, event_id }]);
  },
);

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
