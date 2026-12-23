import type {
  PROFILE_INTERNAL,
  CONTACT_INTERNAL,
  EVENT_INTERNAL,
  IDENTITY_INTERNAL,
  InternalApi,
} from "@jiaoji/schema";
import type { Db } from "@jiaoji/db";
/**
 * 个人主页的接口：账号信息、头像、联系方式、已发布的画像。
 *
 * - 联系方式在库里是密文，只有本人能读全部；别人只能读到“受众”允许他看的，并记一条访问日志。
 * - 14–17 周岁（决定 D5）：不能设“所有人可见”，头像、主页和联系方式只对同一场活动的人开放。
 * - 画像快照是画像服务（任务 21）接入前的过渡：本人点“发布”才存，写入前把正文里的联系方式换成占位符。
 */
import { createContactApi } from "@jiaoji/contact/public";
import { type UserCard } from "@jiaoji/server";
import { createIdentityApi } from "@jiaoji/identity/account/public";
import { createProfileApi } from "../local/profile";
import { createMembershipReader } from "@jiaoji/event/public";
import {
  ContactInput,
  DisplayNameInput,
  Handle,
  MAX_CONTACTS,
  checkContactValue,
  Uuid,
} from "@jiaoji/schema";
import type { MyHome, PublicProfile } from "@jiaoji/schema";

import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { AppError } from "@jiaoji/server";
import type { ApiModule } from "@jiaoji/server";

export type MeAuthentication = (request: Request) => Promise<string | null>;

const AVATAR_LIMIT = 256 * 1024;
const CONTACT_QR_LIMIT = 1024 * 1024;
/** 图片的前几个字节：JPEG、PNG、WebP */
function imageType(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
    return "image/png";
  const riff = String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF";
  if (riff && String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP") return "image/webp";
  return null;
}

const onboardingInput = z.object({
  name: z.string().trim().min(1).max(40),
  role: z.string().trim().min(1).max(160),
  skills: z.array(z.string().trim().min(1).max(80)).max(8),
  interests: z.array(z.string().trim().min(1).max(80)).max(8),
  material: z.string().max(2000),
});

export function createMeModule(
  db: Db,
  authenticate: MeAuthentication,
  /** 写接口只接受来自本站页面的请求 */
  origin: string,
  {
    contactKey,
    contacts,
    profiles,
    identity,
    events,
    clock = () => new Date(),
  }: {
    /** 联系方式在本进程时给密钥；单独部署时给远程客户端 */
    contactKey?: string;
    contacts?: InternalApi<typeof CONTACT_INTERNAL>;
    /** 画像单独部署时传远程客户端 */
    profiles?: InternalApi<typeof PROFILE_INTERNAL>;
    /** 账号单独部署时传远程客户端 */
    identity?: InternalApi<typeof IDENTITY_INTERNAL>;
    /** 活动单独部署时传远程客户端 */
    events?: Pick<InternalApi<typeof EVENT_INTERNAL>, "sharedEvent">;
    clock?: () => Date;
  },
) {
  const accounts = identity ?? createIdentityApi(db);
  if (!contacts && !contactKey) throw new Error("需要联系方式密钥或联系方式服务");
  const book = contacts ?? createContactApi(db, contactKey!);
  const profile = profiles ?? createProfileApi(db, { clock });
  // 画像服务连不上时主页照常打开，只是看不到发布时间
  const publishedAt = (userId: string) =>
    profile.publishedAt({ user_id: userId }).then(
      (result) => result.at,
      (error: unknown) => {
        console.warn("画像服务不可用", error);
        return null;
      },
    );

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
    if (!result.success)
      throw new AppError("validation_failed", "请检查填写的内容", result.error.issues);
    return result.data;
  }

  async function account(userId: string) {
    const { account: row } = await accounts.account({ user_id: userId });
    if (!row || row.status !== "active") throw new AppError("unauthorized", "请先登录");
    return row;
  }

  async function setAvatar(userId: string, bytes: Uint8Array, contentType?: string) {
    const type = imageType(bytes);
    if (!bytes.length || bytes.byteLength > AVATAR_LIMIT || !type || type !== contentType)
      throw new AppError("validation_failed", "头像图片无效或超过 256KB");
    await account(userId);
    const updatedAt = clock();
    await accounts.saveAvatar({
      user_id: userId,
      content_type: type,
      base64: Buffer.from(bytes).toString("base64"),
      updated_at: updatedAt,
    });
    return home(userId);
  }

  const { sharedEvent } = createMembershipReader(db);
  // 连不上活动服务时按“不同场”处理：只会看得更少，不会多看
  const sharesEvent = async (a: string, b: string) =>
    events
      ? events.sharedEvent({ a, b }).then(
          (result) => result.event_id !== null,
          (error: unknown) => {
            console.warn("活动服务不可用", error);
            return false;
          },
        )
      : (await sharedEvent(a, b)) !== null;

  /** 这位访问者能不能看这个人（头像、主页）。未成年人只对同场活动的人开放（D5） */
  async function canSee(viewer: string | null, owner: UserCard) {
    if (viewer === owner.id) return true;
    if (owner.status !== "active") return false;
    if (owner.ageBand === "adult") return true;
    return viewer ? sharesEvent(viewer, owner.id) : false;
  }

  async function byHandle(handle: string) {
    const parsed = Handle.safeParse(handle);
    if (!parsed.success) throw new AppError("not_found", "没有这个主页");
    const { card: row } = await accounts.byHandle({ handle: parsed.data });
    if (!row) throw new AppError("not_found", "没有这个主页");
    return row;
  }

  async function home(userId: string): Promise<MyHome> {
    const user = await account(userId);
    const published = await publishedAt(userId);
    return {
      id: user.id,
      handle: user.handle,
      display_name: user.displayName,
      age_band: user.ageBand as MyHome["age_band"],
      created_at: user.createdAt.toISOString(),
      providers: user.providers,
      has_avatar: Boolean(user.avatarUpdatedAt),
      avatar_version: user.avatarUpdatedAt?.getTime() ?? null,
      share_path: user.handle ? `/p/${user.handle}` : null,
      profile_published_at: published?.toISOString() ?? null,
    };
  }

  function checkContact(input: ContactInput, ageBand: string) {
    const problem = checkContactValue(input.kind, input.value);
    if (problem) throw new AppError("validation_failed", problem);
    if (ageBand !== "adult" && input.audience === "public") {
      throw new AppError(
        "forbidden",
        "未成年人的联系方式不能对所有人公开，请选“同一场活动的人”或更小的范围",
      );
    }
  }

  const register: ApiModule = (api: Hono) => {
    api.use(
      "/me",
      bodyLimit({
        maxSize: 16 * 1024,
        onError: () => {
          throw new AppError("payload_too_large", "内容太长了");
        },
      }),
    );
    api.use(
      "/me/contacts/*",
      bodyLimit({
        maxSize: 16 * 1024,
        onError: () => {
          throw new AppError("payload_too_large", "内容太长了");
        },
      }),
    );
    api.use(
      "/me/avatar",
      bodyLimit({
        maxSize: AVATAR_LIMIT,
        onError: () => {
          throw new AppError("payload_too_large", "头像不能超过 256KB");
        },
      }),
    );
    api.use(
      "/me/contact-qrs/*",
      bodyLimit({
        maxSize: CONTACT_QR_LIMIT,
        onError: () => {
          throw new AppError("payload_too_large", "二维码图片不能超过 1MB");
        },
      }),
    );
    for (const path of ["/me", "/me/*", "/profiles/*"]) {
      api.use(path, async (c, next) => {
        c.header("Cache-Control", "no-store");
        await next();
      });
    }

    api.get("/me", async (c) => c.json(await home(await signedIn(c))));

    // 进场资料由服务端持久化，切换登录域名或设备后仍能交给画像对话。
    api.get("/me/onboarding", async (c) =>
      c.json(await profile.onboarding({ user_id: await signedIn(c) })),
    );
    api.put("/me/onboarding", async (c) => {
      const userId = await writer(c);
      const data = await json(c, onboardingInput);
      return c.json(await profile.saveOnboarding({ user_id: userId, data }));
    });

    api.patch("/me", async (c) => {
      const userId = await writer(c);
      const { display_name: name } = await json(c, DisplayNameInput);
      await account(userId);
      await accounts.rename({ user_id: userId, display_name: name });
      return c.json(await home(userId));
    });

    // ---- 头像 ----
    api.put("/me/avatar", async (c) => {
      const userId = await writer(c);
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      const type = imageType(bytes);
      if (!bytes.length || !type)
        throw new AppError("validation_failed", "请选一张 JPG、PNG 或 WebP 图片");
      return c.json(await setAvatar(userId, bytes, type));
    });
    api.delete("/me/avatar", async (c) => {
      const userId = await writer(c);
      await accounts.removeAvatar({ user_id: userId });
      return c.json(await home(userId));
    });

    // ---- 联系方式二维码（不进入材料、画像或 AI）----
    api.get("/me/contact-qrs", async (c) =>
      c.json(await book.qrStatus({ user_id: await signedIn(c) })),
    );
    api.put("/me/contact-qrs/:kind", async (c) => {
      const userId = await writer(c);
      const kind = c.req.param("kind");
      if (kind !== "wechat" && kind !== "social")
        throw new AppError("not_found", "没有这个二维码类型");
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      const type = imageType(bytes);
      if (!bytes.length || !type)
        throw new AppError("validation_failed", "请选一张 JPG、PNG 或 WebP 二维码图片");
      if (bytes.length > CONTACT_QR_LIMIT)
        throw new AppError("payload_too_large", "二维码图片不能超过 1MB");
      await book.saveQr({
        user_id: userId,
        kind,
        base64: Buffer.from(bytes).toString("base64"),
      });
      return c.json({ kind, uploaded: true });
    });
    api.delete("/me/contact-qrs/:kind", async (c) => {
      const userId = await writer(c);
      const kind = c.req.param("kind");
      if (kind !== "wechat" && kind !== "social")
        throw new AppError("not_found", "没有这个二维码类型");
      await book.removeQr({ user_id: userId, kind });
      return c.body(null, 204);
    });
    api.get("/avatars/:handle", async (c) => {
      const owner = await byHandle(c.req.param("handle"));
      if (!(await canSee(await viewerId(c), owner))) throw new AppError("not_found", "没有头像");
      const { avatar: row } = await accounts.avatar({ user_id: owner.id });
      if (!row) {
        // 与个人画像页共用默认头像。头像 URL 可直接用于 img.src，避免空头像产生 404。
        c.header("Cache-Control", "public, max-age=86400");
        return c.redirect("/avatars/default-circle.png", 302);
      }
      // 带 ?v= 的地址换头像后会变，可以放心缓存；未成年人的只让本人浏览器缓存
      return c.body(Buffer.from(row.base64, "base64"), 200, {
        "Content-Type": row.content_type,
        "Cache-Control":
          owner.ageBand === "adult" ? "public, max-age=86400" : "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      });
    });

    // ---- 联系方式（只有本人能管理）----
    api.get("/me/contacts", async (c) => c.json(await book.list({ user_id: await signedIn(c) })));
    api.post("/me/contacts", async (c) => {
      const userId = await writer(c);
      const input = await json(c, ContactInput);
      const user = await account(userId);
      checkContact(input, user.ageBand);
      const existing = (await book.list({ user_id: userId })).items;
      if (existing.length >= MAX_CONTACTS)
        throw new AppError("conflict", `最多留 ${MAX_CONTACTS} 个联系方式`);
      if (existing.some((item) => item.kind === input.kind && item.value === input.value)) {
        throw new AppError("conflict", "这个联系方式已经添加过了");
      }
      const { id } = await book.add({ user_id: userId, input });
      return c.json({ id, ...input }, 201);
    });
    api.patch("/me/contacts/:id", async (c) => {
      const userId = await writer(c);
      const id = Uuid.safeParse(c.req.param("id"));
      if (!id.success) throw new AppError("not_found", "没有这个联系方式");
      const input = await json(c, ContactInput);
      const user = await account(userId);
      checkContact(input, user.ageBand);
      if (!(await book.update({ user_id: userId, id: id.data, input })).found)
        throw new AppError("not_found", "没有这个联系方式");
      return c.json({ id: id.data, ...input });
    });
    api.delete("/me/contacts/:id", async (c) => {
      const userId = await writer(c);
      const id = Uuid.safeParse(c.req.param("id"));
      if (!id.success) throw new AppError("not_found", "没有这个联系方式");
      await book.remove({ user_id: userId, id: id.data });
      return c.body(null, 204);
    });

    // 取消发布。读写已发布画像走 profile 模块。
    api.delete("/me/profile", async (c) => {
      const userId = await writer(c);
      await profile.unpublish({ user_id: userId });
      return c.json(await home(userId));
    });

    // ---- 别人打开的主页 ----
    api.get("/profiles/:handle", async (c) => {
      const viewer = await viewerId(c);
      const owner = await byHandle(c.req.param("handle"));
      if (!(await canSee(viewer, owner))) throw new AppError("not_found", "没有这个主页");
      const isOwner = viewer === owner.id;
      const published = await publishedAt(owner.id);
      // 联系方式：本人看全部；别人只看受众允许的，并留访问记录。
      // 联系方式服务连不上时主页照常打开，只是不显示联系方式。
      const sameEvent = viewer && !isOwner ? await sharesEvent(viewer, owner.id) : false;
      const visible: PublicProfile["contacts"] = await book
        .visibleTo({ viewer_id: viewer, owner_id: owner.id, same_event: sameEvent })
        .then((result) => result.items)
        .catch((error) => {
          console.warn("联系方式服务不可用", error);
          return [];
        });

      return c.json({
        handle: owner.handle!,
        display_name: owner.displayName,
        has_avatar: Boolean(owner.avatarUpdatedAt),
        avatar_version: owner.avatarUpdatedAt?.getTime() ?? null,
        published_at: published?.toISOString() ?? null,
        contacts: visible,
        is_owner: isOwner,
      } satisfies PublicProfile);
    });
  };

  return { register, setAvatar };
}
