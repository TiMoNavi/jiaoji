/**
 * 个人主页的接口：账号信息、头像、联系方式、已发布的画像。
 *
 * - 联系方式在库里是密文，只有本人能读全部；别人只能读到“受众”允许他看的，并记一条访问日志。
 * - 14–17 周岁（决定 D5）：不能设“所有人可见”，头像、主页和联系方式只对同一场活动的人开放。
 * - 画像快照是画像服务（任务 21）接入前的过渡：本人点“发布”才存，写入前把正文里的联系方式换成占位符。
 */
import {
  contactAccessLog,
  contactChannels,
  contactGrants,
  eventMembers,
  identities,
  profileSnapshots,
  userAvatars,
  users,
} from "@jiaoji/db";
import type { Db } from "@jiaoji/db";
import {
  ContactInput,
  DisplayNameInput,
  Handle,
  MAX_CONTACTS,
  MAX_PROFILE_BYTES,
  checkContactValue,
  Uuid,
} from "@jiaoji/schema";
import type { ContactAudience, ContactKind, MyHome, PublicProfile } from "@jiaoji/schema";
import { and, asc, eq, inArray, or } from "drizzle-orm";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { AppError } from "../app";
import type { ApiModule } from "../app";
import { redactContacts } from "../agent/privacy";
import { createSealer } from "./seal";

export type MeAuthentication = (request: Request) => Promise<string | null>;

const AVATAR_LIMIT = 256 * 1024;
/** 图片的前几个字节：JPEG、PNG、WebP */
function imageType(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  const riff = String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF";
  if (riff && String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP") return "image/webp";
  return null;
}

/** 画像里所有文字里的联系方式换成占位符（联系方式只放在“联系方式”里） */
function scrub(value: unknown): unknown {
  if (typeof value === "string") return redactContacts(value).text;
  if (Array.isArray(value)) return value.map(scrub);
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, scrub(inner)]));
  return value;
}

const profileInput = z.object({ data: z.record(z.string(), z.unknown()) });

export function createMeModule(
  db: Db,
  authenticate: MeAuthentication,
  /** 写接口只接受来自本站页面的请求 */
  origin: string,
  { contactKey, clock = () => new Date() }: { contactKey: string; clock?: () => Date },
) {
  const sealer = createSealer(contactKey);

  async function viewerId(c: Context) {
    return authenticate(c.req.raw);
  }
  async function signedIn(c: Context) {
    const userId = await viewerId(c);
    if (!userId) throw new AppError("unauthorized", "请先登录");
    return userId;
  }
  async function writer(c: Context) {
    if (c.req.header("Origin") !== origin) throw new AppError("forbidden", "请从本站页面提交");
    return signedIn(c);
  }
  async function json<T extends z.ZodType>(c: Context, schema: T) {
    const value: unknown = await c.req.json().catch(() => {
      throw new AppError("bad_request", "请求体必须是 JSON");
    });
    const result = schema.safeParse(value);
    if (!result.success) throw new AppError("validation_failed", "请检查填写的内容", result.error.issues);
    return result.data;
  }

  async function account(userId: string) {
    const [row] = await db.select().from(users).where(eq(users.id, userId));
    if (!row || row.status !== "active") throw new AppError("unauthorized", "请先登录");
    return row;
  }

  /** 两个人有没有同在一场活动里（都已入场） */
  async function sharesEvent(a: string, b: string) {
    const mine = await db
      .select({ id: eventMembers.eventId })
      .from(eventMembers)
      .where(and(eq(eventMembers.userId, a), eq(eventMembers.state, "active")));
    if (!mine.length) return false;
    const [hit] = await db
      .select({ id: eventMembers.eventId })
      .from(eventMembers)
      .where(
        and(
          eq(eventMembers.userId, b),
          eq(eventMembers.state, "active"),
          inArray(
            eventMembers.eventId,
            mine.map((row) => row.id),
          ),
        ),
      )
      .limit(1);
    return Boolean(hit);
  }

  async function connected(a: string, b: string) {
    const [hit] = await db
      .select({ id: contactGrants.id })
      .from(contactGrants)
      .where(
        and(
          eq(contactGrants.status, "accepted"),
          or(
            and(eq(contactGrants.requesterId, a), eq(contactGrants.targetId, b)),
            and(eq(contactGrants.requesterId, b), eq(contactGrants.targetId, a)),
          ),
        ),
      )
      .limit(1);
    return Boolean(hit);
  }

  /** 这位访问者能不能看这个人（头像、主页）。未成年人只对同场活动的人开放（D5） */
  async function canSee(viewer: string | null, owner: typeof users.$inferSelect) {
    if (viewer === owner.id) return true;
    if (owner.status !== "active") return false;
    if (owner.ageBand === "adult") return true;
    return viewer ? sharesEvent(viewer, owner.id) : false;
  }

  async function byHandle(handle: string) {
    const parsed = Handle.safeParse(handle);
    if (!parsed.success) throw new AppError("not_found", "没有这个主页");
    const [row] = await db.select().from(users).where(eq(users.handle, parsed.data));
    if (!row) throw new AppError("not_found", "没有这个主页");
    return row;
  }

  async function home(userId: string): Promise<MyHome> {
    const user = await account(userId);
    const providers = await db
      .select({ provider: identities.provider })
      .from(identities)
      .where(eq(identities.userId, userId));
    const [avatar] = await db
      .select({ updatedAt: userAvatars.updatedAt })
      .from(userAvatars)
      .where(eq(userAvatars.userId, userId));
    const [snapshot] = await db
      .select({ publishedAt: profileSnapshots.publishedAt })
      .from(profileSnapshots)
      .where(eq(profileSnapshots.userId, userId));
    return {
      id: user.id,
      handle: user.handle,
      display_name: user.displayName,
      age_band: user.ageBand as MyHome["age_band"],
      created_at: user.createdAt.toISOString(),
      providers: [...new Set(providers.map((row) => row.provider))],
      has_avatar: Boolean(avatar),
      avatar_version: avatar?.updatedAt.getTime() ?? null,
      share_path: user.handle ? `/p/${user.handle}` : null,
      profile_published_at: snapshot?.publishedAt.toISOString() ?? null,
    };
  }

  async function contactsOf(userId: string) {
    const rows = await db
      .select()
      .from(contactChannels)
      .where(eq(contactChannels.userId, userId))
      .orderBy(asc(contactChannels.id));
    return rows.flatMap((row) =>
      row.valueCiphertext
        ? [
            {
              id: row.id,
              kind: row.kind as ContactKind,
              label: row.label ?? "",
              value: sealer.open(row.valueCiphertext),
              audience: row.audience as ContactAudience,
            },
          ]
        : [],
    );
  }

  function checkContact(input: ContactInput, ageBand: string) {
    const problem = checkContactValue(input.kind, input.value);
    if (problem) throw new AppError("validation_failed", problem);
    if (ageBand !== "adult" && input.audience === "public") {
      throw new AppError("forbidden", "未成年人的联系方式不能对所有人公开，请选“同一场活动的人”或更小的范围");
    }
  }

  const register: ApiModule = (api: Hono) => {
    api.use("/me", bodyLimit({ maxSize: 16 * 1024, onError: () => { throw new AppError("payload_too_large", "内容太长了"); } }));
    api.use("/me/contacts/*", bodyLimit({ maxSize: 16 * 1024, onError: () => { throw new AppError("payload_too_large", "内容太长了"); } }));
    api.use("/me/avatar", bodyLimit({ maxSize: AVATAR_LIMIT, onError: () => { throw new AppError("payload_too_large", "头像不能超过 256KB"); } }));
    api.use("/me/profile", bodyLimit({ maxSize: MAX_PROFILE_BYTES + 4096, onError: () => { throw new AppError("payload_too_large", "画像内容太大了"); } }));
    for (const path of ["/me", "/me/*", "/profiles/*"]) {
      api.use(path, async (c, next) => {
        c.header("Cache-Control", "no-store");
        await next();
      });
    }

    api.get("/me", async (c) => c.json(await home(await signedIn(c))));

    api.patch("/me", async (c) => {
      const userId = await writer(c);
      const { display_name: name } = await json(c, DisplayNameInput);
      await account(userId);
      await db.update(users).set({ displayName: name }).where(eq(users.id, userId));
      return c.json(await home(userId));
    });

    // ---- 头像 ----
    api.put("/me/avatar", async (c) => {
      const userId = await writer(c);
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      const type = imageType(bytes);
      if (!bytes.length || !type) throw new AppError("validation_failed", "请选一张 JPG、PNG 或 WebP 图片");
      const values = { contentType: type, bytes, updatedAt: clock() };
      await db
        .insert(userAvatars)
        .values({ userId, ...values })
        .onConflictDoUpdate({ target: userAvatars.userId, set: values });
      return c.json(await home(userId));
    });
    api.delete("/me/avatar", async (c) => {
      const userId = await writer(c);
      await db.delete(userAvatars).where(eq(userAvatars.userId, userId));
      return c.json(await home(userId));
    });
    api.get("/avatars/:handle", async (c) => {
      const owner = await byHandle(c.req.param("handle"));
      if (!(await canSee(await viewerId(c), owner))) throw new AppError("not_found", "没有头像");
      const [row] = await db.select().from(userAvatars).where(eq(userAvatars.userId, owner.id));
      if (!row) throw new AppError("not_found", "没有头像");
      // 带 ?v= 的地址换头像后会变，可以放心缓存；未成年人的只让本人浏览器缓存
      return c.body(Buffer.from(row.bytes), 200, {
        "Content-Type": row.contentType,
        "Cache-Control": owner.ageBand === "adult" ? "public, max-age=86400" : "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      });
    });

    // ---- 联系方式（只有本人能管理）----
    api.get("/me/contacts", async (c) => c.json({ items: await contactsOf(await signedIn(c)) }));
    api.post("/me/contacts", async (c) => {
      const userId = await writer(c);
      const input = await json(c, ContactInput);
      const user = await account(userId);
      checkContact(input, user.ageBand);
      const existing = await contactsOf(userId);
      if (existing.length >= MAX_CONTACTS) throw new AppError("conflict", `最多留 ${MAX_CONTACTS} 个联系方式`);
      if (existing.some((item) => item.kind === input.kind && item.value === input.value)) {
        throw new AppError("conflict", "这个联系方式已经添加过了");
      }
      const [row] = await db
        .insert(contactChannels)
        .values({
          userId,
          kind: input.kind,
          label: input.label || null,
          valueCiphertext: sealer.seal(input.value),
          audience: input.audience,
        })
        .returning({ id: contactChannels.id });
      return c.json({ id: row!.id, ...input }, 201);
    });
    api.patch("/me/contacts/:id", async (c) => {
      const userId = await writer(c);
      const id = Uuid.safeParse(c.req.param("id"));
      if (!id.success) throw new AppError("not_found", "没有这个联系方式");
      const input = await json(c, ContactInput);
      const user = await account(userId);
      checkContact(input, user.ageBand);
      const updated = await db
        .update(contactChannels)
        .set({
          kind: input.kind,
          label: input.label || null,
          valueCiphertext: sealer.seal(input.value),
          audience: input.audience,
        })
        .where(and(eq(contactChannels.id, id.data), eq(contactChannels.userId, userId)))
        .returning({ id: contactChannels.id });
      if (!updated.length) throw new AppError("not_found", "没有这个联系方式");
      return c.json({ id: id.data, ...input });
    });
    api.delete("/me/contacts/:id", async (c) => {
      const userId = await writer(c);
      const id = Uuid.safeParse(c.req.param("id"));
      if (!id.success) throw new AppError("not_found", "没有这个联系方式");
      await db
        .delete(contactChannels)
        .where(and(eq(contactChannels.id, id.data), eq(contactChannels.userId, userId)));
      return c.body(null, 204);
    });

    // ---- 画像快照 ----
    api.get("/me/profile", async (c) => {
      const userId = await signedIn(c);
      const [row] = await db.select().from(profileSnapshots).where(eq(profileSnapshots.userId, userId));
      return c.json({ profile: row?.data ?? null, published_at: row?.publishedAt.toISOString() ?? null });
    });
    api.put("/me/profile", async (c) => {
      const userId = await writer(c);
      const { data } = await json(c, profileInput);
      const clean = scrub(data) as Record<string, unknown>;
      if (JSON.stringify(clean).length > MAX_PROFILE_BYTES) throw new AppError("payload_too_large", "画像内容太大了");
      const now = clock();
      const [current] = await db.select({ version: profileSnapshots.version }).from(profileSnapshots).where(eq(profileSnapshots.userId, userId));
      const values = { data: clean, version: (current?.version ?? 0) + 1, publishedAt: now };
      await db
        .insert(profileSnapshots)
        .values({ userId, ...values })
        .onConflictDoUpdate({ target: profileSnapshots.userId, set: values });
      return c.json(await home(userId));
    });
    api.delete("/me/profile", async (c) => {
      const userId = await writer(c);
      await db.delete(profileSnapshots).where(eq(profileSnapshots.userId, userId));
      return c.json(await home(userId));
    });

    // ---- 别人打开的主页 ----
    api.get("/profiles/:handle", async (c) => {
      const viewer = await viewerId(c);
      const owner = await byHandle(c.req.param("handle"));
      if (!(await canSee(viewer, owner))) throw new AppError("not_found", "没有这个主页");
      const isOwner = viewer === owner.id;
      const [snapshot] = await db.select().from(profileSnapshots).where(eq(profileSnapshots.userId, owner.id));
      const [avatar] = await db.select({ updatedAt: userAvatars.updatedAt }).from(userAvatars).where(eq(userAvatars.userId, owner.id));

      // 联系方式：本人看全部；别人只看受众允许的，并留访问记录
      const visible: PublicProfile["contacts"] = [];
      const all = await contactsOf(owner.id);
      if (isOwner) visible.push(...all.map(({ kind, label, value }) => ({ kind, label, value })));
      else if (all.length) {
        const insider = viewer ? await sharesEvent(viewer, owner.id) : false;
        const linked = viewer ? await connected(viewer, owner.id) : false;
        for (const item of all) {
          const allowed =
            item.audience === "public" ||
            (item.audience === "event" && insider) ||
            (item.audience === "connected" && linked);
          if (!allowed) continue;
          visible.push({ kind: item.kind, label: item.label, value: item.value });
          await db.insert(contactAccessLog).values({ viewerId: viewer, ownerId: owner.id, channelId: item.id, context: "profile" });
        }
      }

      return c.json({
        handle: owner.handle!,
        display_name: owner.displayName,
        has_avatar: Boolean(avatar),
        avatar_version: avatar?.updatedAt.getTime() ?? null,
        profile: snapshot?.data ?? null,
        published_at: snapshot?.publishedAt.toISOString() ?? null,
        contacts: visible,
        is_owner: isOwner,
      } satisfies PublicProfile);
    });
  };

  return { register };
}
