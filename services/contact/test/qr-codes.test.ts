import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import type { ContactCodeKind } from "@jiaoji/schema";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { contactQrCodes as codes } from "../src/db";
import { eraseContacts } from "../src/public";
import { campus } from "./fixtures/campus";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(() => memory?.pg.close());

const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0xff, 0x80, 0x03]);
const legacy = { encrypted: false, audience: null, bytes };

function collection() {
  const group = campus(db);
  const { api, alice, bob, event } = group;
  const reader = { viewer_id: alice, owner_id: bob, event_id: event, pub_no: 1 };
  const stored = async (kind: ContactCodeKind, userId = bob) => {
    const [row] = await db
      .select()
      .from(codes)
      .where(and(eq(codes.userId, userId), eq(codes.kind, kind)));
    return row;
  };
  const setting = async (kind: ContactCodeKind) => {
    const { items } = await api.qrSettings({ user_id: bob });
    return items.find((item) => item.kind === kind)!;
  };
  const permission = async (kind: ContactCodeKind, viewer_id = alice) => {
    const panel = await api.contactSection({ ...reader, viewer_id });
    const found = panel.items.find((item) => item.kind === kind);
    if (!found || !("ticket" in found)) throw Error("没有这项授权");
    return { ...reader, viewer_id, kind, ticket: found.ticket };
  };
  return { ...group, reader, stored, setting, permission };
}

it.each(["connected", "owner", "event"] as const)(
  "迁移行首次由本人明确选 %s，原字节转为密文，另一项保持不变",
  async (audience) => {
    const { api, bob, reader, decide, submit, setting, stored, permission } = collection();
    await db
      .insert(codes)
      .values(["wechat", "social"].map((kind) => ({ userId: bob, kind, ...legacy })));
    await decide(await submit(), bob);
    expect((await api.contactSection(reader)).items).toEqual([]);
    const own = await permission("wechat", bob);
    expect((await api.contactImage(own)).base64).toBe(bytes.toString("base64"));
    expect(await stored("wechat")).toMatchObject({ encrypted: false, audience: null });
    const item = await setting("wechat");
    const other = await setting("social");
    expect(item).toMatchObject({ audience: "owner", legacy: true });
    await api.setQrAudience({ user_id: bob, kind: item.kind, revision: item.revision, audience });
    const latest = await stored("wechat");
    expect(latest).toMatchObject({ encrypted: true, audience });
    expect(Buffer.from(latest!.bytes).equals(bytes)).toBe(false);
    expect(await setting("wechat")).toMatchObject({ audience, legacy: false });
    expect(await setting("social")).toEqual(other);
    expect(await stored("social")).toMatchObject({ encrypted: false, audience: null });
    await expect(api.contactImage(own)).rejects.toThrow();
    const allowed = await permission("wechat", audience === "owner" ? bob : reader.viewer_id);
    expect((await api.contactImage(allowed)).base64).toBe(bytes.toString("base64"));
    if (audience === "owner") expect((await api.contactSection(reader)).items).toEqual([]);
  },
);

it("认证失败、跨账号或跨种类的密文都不能当作原图交付，即使存入了图片头", async () => {
  const { book, api, bob, charlie, stored, permission } = collection();
  await book.saveQr(bob, "wechat", bytes, "event");
  await book.saveQr(bob, "social", bytes, "event");
  await book.saveQr(charlie, "wechat", bytes, "event");
  const originals = await Promise.all([
    stored("wechat"),
    stored("social"),
    stored("wechat", charlie),
  ]);
  const damaged = Buffer.from(originals[0]!.bytes);
  damaged[0] = damaged[0]! ^ 1;
  for (const invalid of [damaged, bytes, originals[1]!.bytes, originals[2]!.bytes]) {
    await db.update(codes).set({ bytes: invalid }).where(eq(codes.id, originals[0]!.id));
    await expect(api.contactImage(await permission("wechat"))).rejects.toMatchObject({
      code: "unavailable",
    });
  }
});

it("改第二项只废除该项取图凭据，全部条目的内部复核值同步失效", async () => {
  const { book, api, bob, reader, setting, permission } = collection();
  await book.saveQr(bob, "wechat", bytes, "event");
  await book.saveQr(bob, "social", bytes, "event");
  const first = await permission("wechat");
  const second = await permission("social");
  const { viewer_id, owner_id, event_id } = reader;
  const check = {
    viewer_id,
    owner_id,
    event_id,
    revision: (await api.contactSection(reader)).revision!,
  };
  expect(await api.confirmRead(check)).toEqual({ valid: true });
  const unchanged = await setting("wechat");
  await api.setQrAudience({
    user_id: bob,
    kind: "social",
    revision: (await setting("social")).revision,
    audience: "owner",
  });
  expect(await api.confirmRead(check)).toEqual({ valid: false });
  expect(await setting("wechat")).toEqual(unchanged);
  expect((await api.contactImage(first)).base64).toBe(bytes.toString("base64"));
  await expect(api.contactImage(second)).rejects.toThrow();
});

it("1 MB 二进制读写不损失字节，超限不会覆盖原图，注销删除本人所有种类", async () => {
  const { book, api, bob, charlie, stored, permission } = collection();
  const full = Buffer.alloc(1024 ** 2, bytes);
  await book.saveQr(bob, "wechat", full, "event");
  await book.saveQr(bob, "social", bytes);
  await book.saveQr(charlie, "wechat", bytes, "owner");
  await db.insert(codes).values({ userId: bob, kind: randomUUID(), ...legacy });
  const first = await permission("wechat");
  const encrypted = await stored("wechat");
  expect(encrypted!.bytes.byteLength).toBeGreaterThan(full.byteLength);
  await expect(book.saveQr(bob, "wechat", Buffer.alloc(1024 ** 2 + 1))).rejects.toThrow();
  expect((await api.contactImage(first)).base64 === full.toString("base64")).toBe(true);
  await eraseContacts(db, bob);
  expect(await db.select().from(codes).where(eq(codes.userId, bob))).toEqual([]);
  expect(await stored("wechat", charlie)).toBeDefined();
  await expect(api.contactImage(first)).rejects.toThrow();
});
