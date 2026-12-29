import { randomUUID } from "node:crypto";
import { contactChannels, contactQrCodes } from "@jiaoji/contact/db";
import { events } from "@jiaoji/event/db";
import { eventMembers } from "@jiaoji/signup/db";
import { users } from "@jiaoji/identity/db";
import { createOnboardingModule } from "@jiaoji/onboarding";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { EMPTY_EVENT_INFO } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "@jiaoji/server";
import { publishProfile } from "./support/local/publication";
import { createProfileApi } from "./support/local/profile";
import { createMeModule } from "./support/local/me";

const origin = "https://jiaoji.test";
/** 测试里读响应体不逐个写类型，当成任意 JSON 用 */
/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
type Reply = Omit<Response, "json"> & { json(): Promise<any> };
// 最小的 JPEG 头，够过类型检查
const jpeg = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0,
]);

describe("个人主页", () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>;
  let db: Db;
  let app: ReturnType<typeof createApp>["app"];

  beforeAll(async () => {
    testDb = await createTestDb();
    db = testDb.db as unknown as Db;
    const me = createMeModule(db, async (request) => request.headers.get("X-Test-User"), origin, {
      contactKey: "test-contact-key-0123456789-0123456789",
    });
    const onboarding = createOnboardingModule(
      db,
      async (request) => request.headers.get("X-Test-User"),
      origin,
    );
    app = createApp([me.register, onboarding.register]).app;
  }, 60_000);
  afterAll(async () => testDb?.pg.close());

  async function person(name: string, handle: string) {
    const id = randomUUID();
    await db.insert(users).values({ id, displayName: name, handle });
    return id;
  }
  function call(
    userId: string | null,
    method: string,
    path: string,
    body?: unknown,
    raw?: Uint8Array,
  ): Promise<Reply> {
    return app.request(`${origin}/api${path}`, {
      method,
      headers: {
        Origin: origin,
        ...(raw ? { "Content-Type": "image/jpeg" } : { "Content-Type": "application/json" }),
        ...(userId ? { "X-Test-User": userId } : {}),
      },
      ...(raw ? { body: raw } : body ? { body: JSON.stringify(body) } : {}),
    }) as unknown as Promise<Reply>;
  }

  it("本人能改昵称，需要登录且来自本站", async () => {
    const id = await person("阿甲", "ajia-1");
    expect((await call(null, "GET", "/me")).status).toBe(401);
    const changed = await call(id, "PATCH", "/me", { display_name: "  新昵称 " });
    expect(changed.status).toBe(200);
    expect((await changed.json()).display_name).toBe("新昵称");
    expect((await call(id, "PATCH", "/me", { display_name: "" })).status).toBe(422);
    const foreign = await app.request(`${origin}/api/me`, {
      method: "PATCH",
      headers: {
        Origin: "https://evil.test",
        "Content-Type": "application/json",
        "X-Test-User": id,
      },
      body: JSON.stringify({ display_name: "x" }),
    });
    expect(foreign.status).toBe(403);
  });

  it("进场资料保存在账号下供重复登录和画像对话复用，并在服务端隐藏联系方式", async () => {
    const id = await person("进场用户", "intake-user");
    expect((await call(null, "GET", "/me/onboarding")).status).toBe(401);
    expect(await (await call(id, "GET", "/me/onboarding")).json()).toEqual({
      profile: null,
      updated_at: null,
    });
    const saved = await call(id, "PUT", "/me/onboarding", {
      name: "进场用户",
      role: "产品 / 设计",
      skills: ["访谈"],
      interests: ["徒步"],
      material: "邮箱 test@example.com，做过原型",
    });
    expect(saved.status).toBe(200);
    const response = await saved.json();
    expect(response.profile).toMatchObject({
      name: "进场用户",
      role: "产品 / 设计",
      skills: ["访谈"],
      interests: ["徒步"],
    });
    expect(response.profile.material).not.toContain("test@example.com");
    expect(response.updated_at).toBeTruthy();
    expect(await (await call(id, "GET", "/me/onboarding")).json()).toEqual(response);
    expect(
      (
        await call(id, "PUT", "/me/onboarding", {
          name: "",
          role: "产品",
          skills: [],
          interests: [],
          material: "",
        })
      ).status,
    ).toBe(422);
  });

  it("头像：只收图片，换了头像版本号会变，别人能按主页地址看到", async () => {
    const id = await person("阿乙", "ayi-2");
    expect((await call(id, "PUT", "/me/avatar", undefined, new Uint8Array([1, 2, 3]))).status).toBe(
      422,
    );
    const saved = await call(id, "PUT", "/me/avatar", undefined, jpeg);
    expect(saved.status).toBe(200);
    expect((await saved.json()).has_avatar).toBe(true);
    expect((await call(null, "GET", "/avatars/ayi-2")).status).toBe(404);
    await publishProfile(db, id, true);
    const shown = await call(null, "GET", "/avatars/ayi-2");
    expect(shown.status).toBe(200);
    expect(shown.headers.get("Cache-Control")).toContain("no-store");
    expect(shown.headers.get("Content-Type")).toBe("image/jpeg");
    expect((await call(id, "DELETE", "/me/avatar")).status).toBe(200);
    const fallback = await call(id, "GET", "/avatars/ayi-2");
    expect(fallback.status).toBe(302);
    expect(fallback.headers.get("Location")).toBe("/avatars/default-circle.png");
  });

  it("联系方式二维码仅本人可上传、查看状态和移除，且不进入公开主页", async () => {
    const id = await person("二维码用户", "qr-user");
    expect((await call(null, "PUT", "/me/contact-qrs/wechat", undefined, jpeg)).status).toBe(401);
    expect((await call(id, "GET", "/me/contact-qrs")).status).toBe(200);
    const uploaded = await call(id, "PUT", "/me/contact-qrs/wechat", undefined, jpeg);
    expect(uploaded.status).toBe(200);
    expect(await (await call(id, "GET", "/me/contact-qrs")).json()).toEqual({
      wechat: true,
      social: false,
    });
    expect(
      (await call(id, "PUT", "/me/contact-qrs/social", undefined, new Uint8Array([1]))).status,
    ).toBe(422);
    const [stored] = await db.select().from(contactQrCodes).where(eq(contactQrCodes.userId, id));
    expect(stored).toMatchObject({ kind: "wechat", encrypted: true, audience: null });
    expect(stored?.bytes).not.toEqual(jpeg);
    expect((await call(id, "DELETE", "/me/contact-qrs/wechat")).status).toBe(204);
    expect(await (await call(id, "GET", "/me/contact-qrs")).json()).toEqual({
      wechat: false,
      social: false,
    });
  });

  it("注册补存只写当前本人，登录切换后拒绝旧页，账号核对号不进联系方式", async () => {
    const owner = await person("风舟", "fengzhou-20");
    const other = await person("松墨", "songmo-20");
    const contact = { kind: "email", value: "leaf@example.test", label: "", audience: "connected" };
    const body = { ...contact, expected_user_id: owner };
    expect((await call(null, "POST", "/me/contacts", body)).status).toBe(401);
    expect((await call(other, "POST", "/me/contacts", body)).status).toBe(403);
    for (const id of [owner, other]) {
      expect((await (await call(id, "GET", "/me/contacts")).json()).items).toEqual([]);
    }
    const saved = await call(owner, "POST", "/me/contacts", body);
    expect(saved.status).toBe(201);
    expect(await saved.json()).toEqual({ ...contact, id: expect.any(String) });
    const me = await (await call(owner, "GET", "/me")).json();
    expect(JSON.stringify(me)).not.toContain(contact.value);
    expect(me).not.toHaveProperty("expected_user_id");
  });

  it("联系方式在库里是密文，只有本人能管理；格式不对会拒绝", async () => {
    const id = await person("阿丙", "abing-3");
    const made = await call(id, "POST", "/me/contacts", {
      kind: "wechat_id",
      value: "abing_wx2026",
      label: "工作",
      audience: "event",
    });
    expect(made.status).toBe(201);
    const [row] = await db.select().from(contactChannels).where(eq(contactChannels.userId, id));
    expect(Buffer.from(row!.valueCiphertext!).toString("utf8")).not.toContain("abing_wx2026");
    expect((await (await call(id, "GET", "/me/contacts")).json()).items[0].value).toBe(
      "abing_wx2026",
    );
    expect(
      (
        await call(id, "POST", "/me/contacts", {
          kind: "email",
          value: "不是邮箱",
          audience: "owner",
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await call(id, "POST", "/me/contacts", {
          kind: "wechat_id",
          value: "abing_wx2026",
          audience: "owner",
        })
      ).status,
    ).toBe(409);
    const other = await person("路人", "lren-4");
    const { id: contactId } = await made.json();
    expect((await call(other, "DELETE", `/me/contacts/${contactId}`)).status).toBe(204);
    expect((await (await call(id, "GET", "/me/contacts")).json()).items).toHaveLength(1);
    expect((await call(id, "DELETE", `/me/contacts/${contactId}`)).status).toBe(204);
    expect((await (await call(id, "GET", "/me/contacts")).json()).items).toHaveLength(0);
  });

  it("发布状态暂时无法核实，访客看不到头像和联系渠道，本人仍能维护账号", async () => {
    const id = await person("镜湖", "jinghu-12");
    await publishProfile(db, id, true);
    await call(id, "PUT", "/me/avatar", undefined, jpeg);
    const unavailable = async () => {
      throw new Error("模拟画像服务中断");
    };
    const me = createMeModule(db, async (req) => req.headers.get("X-Test-User"), origin, {
      contactKey: "test-contact-key-0123456789-0123456789",
      profiles: {
        ...createProfileApi(db),
        publishedAt: unavailable,
        publishedSummary: unavailable,
      },
    });
    const degraded = createApp([me.register]).app;
    for (const path of ["profiles", "avatars"]) {
      const response = await degraded.request(`${origin}/api/${path}/jinghu-12`);
      expect(response.status).toBe(404);
      expect(await response.text()).not.toContain("镜湖");
    }
    const own = await degraded.request(`${origin}/api/me`, { headers: { "X-Test-User": id } });
    expect(await own.json()).toMatchObject({
      display_name: "镜湖",
      public_page: false,
      share_path: null,
    });
  });

  it("切换登录账号后，旧页面不能上传或删除另一个账号的二维码", async () => {
    const first = await person("原账号", "original-code");
    const next = await person("另一位", "other-code");
    const path = "/me/contact-qrs/social?expected_user_id=";
    const own = path + next;
    const old = path + first;
    expect((await call(next, "PUT", own, undefined, jpeg)).status).toBe(200);
    const state = () =>
      call(next, "GET", "/me/contact-qrs/settings").then((response) => response.json());
    const before = await state();
    for (const query of [old, own + "&expected_user_id=" + first, path]) {
      const upload = await call(next, "PUT", query + "&audience=connected", undefined, jpeg);
      expect(upload.status).toBe(403);
      expect((await call(next, "DELETE", query)).status).toBe(403);
      expect(await state()).toEqual(before);
    }
    expect((await call(next, "DELETE", own)).status).toBe(204);
    expect(await state()).toEqual({ user_id: next, items: [] });
  });

  async function joinSameEvent(owner: string, mate: string) {
    const [event] = await db
      .insert(events)
      .values({ info: EMPTY_EVENT_INFO, createdBy: owner, status: "published" })
      .returning();
    for (const user of [owner, mate])
      await db
        .insert(eventMembers)
        .values({ eventId: event!.id, userId: user, state: "active", joinedAt: new Date() });
  }

  it("匿名读者没有联系方式，登录后按公开、同场和本人分别核验", async () => {
    const owner = await person("主人", "zhuren-5");
    const mate = await person("同场", "tongchang-6");
    const stranger = await person("陌生人", "mosheng-7");
    await call(owner, "POST", "/me/contacts", {
      kind: "email",
      value: "pub@example.com",
      audience: "public",
    });
    await call(owner, "POST", "/me/contacts", {
      kind: "wechat_id",
      value: "zhuren_event",
      audience: "event",
    });
    await call(owner, "POST", "/me/contacts", {
      kind: "phone",
      value: "13800138000",
      audience: "owner",
    });
    await joinSameEvent(owner, mate);

    await publishProfile(db, owner, true);
    const me = await (await call(owner, "GET", "/me")).json();
    expect(me).toMatchObject({ public_page: true, share_path: "/p/zhuren-5" });
    expect(me).not.toHaveProperty("age_band");
    const kinds = async (viewer: string | null) =>
      (await (await call(viewer, "GET", "/profiles/zhuren-5")).json()).contacts
        .map((c: { kind: string }) => c.kind)
        .sort();
    expect(await kinds(null)).toEqual([]);
    expect(await kinds(stranger)).toEqual(["email"]);
    expect(await kinds(mate)).toEqual(["email", "wechat_id"]);
    expect(await kinds(owner)).toEqual(["email", "phone", "wechat_id"]);
    const saved = await call(owner, "DELETE", "/me/profile");
    expect(await saved.json()).toMatchObject({ public_page: false, share_path: null });
    expect((await call(null, "GET", "/profiles/zhuren-5")).status).toBe(404);
    expect((await call(mate, "GET", "/profiles/zhuren-5")).status).toBe(404);
  });

  it("主页、头像、联系渠道均以发布、同场和明确的场外公开选择为准", async () => {
    const owner = await person("临风", "linfeng-8");
    const mate = await person("同场", "mate-9");
    const stranger = await person("路过", "visitor-10");
    const contact = { kind: "email", value: "linfeng@example.com", audience: "public" };
    expect((await call(owner, "POST", "/me/contacts", contact)).status).toBe(201);
    await call(owner, "PUT", "/me/avatar", undefined, jpeg);
    await joinSameEvent(owner, mate);

    const check = async (viewer: string | null, status: number) => {
      expect((await call(viewer, "GET", "/profiles/linfeng-8")).status).toBe(status);
      expect((await call(viewer, "GET", "/avatars/linfeng-8")).status).toBe(status);
    };
    await check(owner, 200);
    await check(mate, 404);
    await publishProfile(db, owner);
    await check(null, 404);
    await check(stranger, 404);
    await check(mate, 200);
    expect(await (await call(mate, "GET", "/profiles/linfeng-8")).json()).toMatchObject({
      public_page: false,
      contacts: [{ value: contact.value }],
    });
    expect(await (await call(owner, "GET", "/me")).json()).toMatchObject({
      public_page: false,
      share_path: null,
    });
    expect((await call(owner, "DELETE", "/me/profile")).status).toBe(200);
    await check(mate, 404);
  });

  it("未发布的人可取消发布，只有本人能查看账号和联系渠道", async () => {
    const id = await person("发布者", "fabu-11");
    expect((await call(id, "DELETE", "/me/profile")).status).toBe(200);
    expect((await call(null, "GET", "/profiles/fabu-11")).status).toBe(404);
    const seen = await (await call(id, "GET", "/profiles/fabu-11")).json();
    expect(seen.published_at).toBeNull();
    expect(seen.public_page).toBe(false);
    expect(seen).not.toHaveProperty("profile");
  });
});
