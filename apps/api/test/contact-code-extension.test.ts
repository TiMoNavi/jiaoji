import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { CONTACT_CODE_KINDS, ContactCodeKind, type ProfileContactSection } from "@jiaoji/schema";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { accept, contactRoom, jpeg, type Room } from "./support/contact-reader";

// 测试装配只额外声明一种联系方式，类型校验、读写接口和存储均走原有实现。
vi.mock("../../../packages/schema/src/contact-methods", async (original) => {
  const { CONTACT_METHODS } = await original<{ CONTACT_METHODS: readonly unknown[] }>();
  return {
    CONTACT_METHODS: [...CONTACT_METHODS, { kind: "team_chat", name: "群二维码", format: "qr" }],
  };
});

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(() => memory?.pg.close());

const path = "/me/contact-qrs";
const extra = path + "/team_chat";
const full = Buffer.alloc(1024 ** 2, Buffer.from(jpeg));

function address(profile: string, panel: ProfileContactSection, kind: string) {
  const item = panel.items.find((entry) => entry.kind === kind);
  if (!item || !("ticket" in item)) throw new Error("没有找到获准的图片");
  return profile + "/images/" + kind + "?ticket=" + item.ticket;
}

async function uploadAll({ call, owner, settings }: Room) {
  expect(ContactCodeKind.parse("team_chat")).toBe("team_chat");
  expect(CONTACT_CODE_KINDS).toContainEqual({ kind: "team_chat", name: "群二维码", format: "qr" });
  const auth = "?expected_user_id=" + owner;
  expect((await call(owner, extra + auth + "&audience=owner", "PUT", full)).status).toBe(200);
  expect((await call(owner, path + "/social" + auth, "PUT", jpeg)).status).toBe(200);
  const first = path + "/wechat" + auth + "&audience=connected";
  expect((await call(owner, first, "PUT", jpeg)).status).toBe(200);
  expect(await (await call(owner, path)).json()).toEqual({
    wechat: true,
    social: true,
    team_chat: true,
  });
  const { items } = await settings();
  expect(items.map((item) => item.kind)).toEqual(CONTACT_CODE_KINDS.map(({ kind }) => kind));
  return items;
}

async function authorizeThird(group: Room) {
  const { call, read, viewer, owner, stranger, settings } = group;
  const items = await uploadAll(group);
  expect((await read(viewer)).items).toEqual([{ kind: "wechat" }]);
  const change = { expected_user_id: owner, audience: "connected", revision: items[2]!.revision };
  expect((await call(owner, extra, "PATCH", change)).status).toBe(200);
  expect((await settings()).items.slice(0, 2)).toEqual(items.slice(0, 2));
  const hidden = [{ kind: "wechat" }, { kind: "team_chat" }];
  for (const user of [null, viewer, stranger]) expect((await read(user)).items).toEqual(hidden);
  return accept(group);
}

it("只加一条群二维码说明即可在原接口独立授权、取图和删除，不暴露给陌生人，不影响其他项", async () => {
  const group = await contactRoom(db);
  const { owner, viewer, stranger, read, call, profile, settings } = group;
  await authorizeThird(group);
  const panel = await read(viewer);
  const ticket = address(profile, panel, "team_chat");
  const first = address(profile, panel, "wechat");
  const response = await call(viewer, ticket);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(Buffer.from(await response.arrayBuffer()).equals(full)).toBe(true);
  for (const user of [stranger, null, owner]) expect((await call(user, ticket)).ok).toBe(false);
  expect((await call(viewer, ticket.replace("/team_chat?", "/wechat?"))).status).toBe(404);
  expect((await call(stranger, extra + "?expected_user_id=" + owner, "DELETE")).status).toBe(403);
  expect((await call(owner, extra + "?expected_user_id=" + owner, "DELETE")).status).toBe(204);
  expect((await call(viewer, ticket)).status).toBe(404);
  expect((await call(viewer, first)).status).toBe(200);
  expect((await settings()).items.map((row) => row.kind)).toEqual(["wechat", "social"]);
  expect(await (await call(owner, path)).json()).toEqual({
    wechat: true,
    social: true,
    team_chat: false,
  });
});

it("第三种的旧地址在解除好友、重新加回、同种替换和收紧范围后都不再有效", async () => {
  const group = await contactRoom(db);
  const { owner, viewer, read, call, profile, settings } = group;
  const grant = await authorizeThird(group);
  const current = async () => address(profile, await read(viewer), "team_chat");
  const old = await current();
  expect((await call(viewer, "/contacts/friends/" + grant, "DELETE")).status).toBe(204);
  expect((await call(viewer, old)).status).toBe(404);
  await accept(group);
  expect((await call(viewer, old)).status).toBe(404);
  const replaced = await current();
  expect((await call(owner, extra + "?audience=connected", "PUT", jpeg)).status).toBe(200);
  expect((await call(viewer, replaced)).status).toBe(404);
  const hidden = await current();
  const revision = (await settings()).items[2]!.revision;
  const change = { expected_user_id: owner, audience: "owner", revision };
  expect((await call(owner, extra, "PATCH", change)).status).toBe(200);
  expect((await call(viewer, hidden)).status).toBe(404);
  expect((await read(viewer)).items.map((item) => item.kind)).toEqual(["wechat"]);
  expect((await call(owner, path + "/unknown", "PUT", jpeg)).status).toBe(404);
});
