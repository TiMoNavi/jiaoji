/**
 * 个人主页的接口：账号信息、头像、联系方式、已发布的画像。
 *
 * - 联系方式在库里是密文，只有本人能读全部；别人只能读到“受众”允许他看的，并记一条访问日志。
 * - 只对本人或满足本次发布范围的读者展示。撤回后旧地址不再对他人开放。
 * - 本人通过这里取消发布，读取公开主页时由画像服务提供发布时间。
 */
import { DisplayNameInput, type PublicProfile } from "@jiaoji/schema";
import { AppError, jsonBody, type ApiModule } from "@jiaoji/server";
import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  AVATAR_LIMIT,
  avatarWriter,
  registerAvatarChanges,
  registerAvatarReader,
  visibleAvatarVersion,
} from "./avatars";
import { CONTACT_QR_LIMIT, registerContacts, registerContactQrs } from "./contacts";
import { createMeContext, type MeAuthentication, type MeContext, type MeServices } from "./context";

export type { MeAuthentication } from "./context";

function limitBody(maxSize: number, message: string) {
  return bodyLimit({
    maxSize,
    onError: () => {
      throw new AppError("payload_too_large", message);
    },
  });
}

function registerLimits(api: Hono) {
  api.use("/me", limitBody(16 * 1024, "内容太长了"));
  api.use("/me/contacts/*", limitBody(16 * 1024, "内容太长了"));
  api.use("/me/avatar", limitBody(AVATAR_LIMIT, "头像不能超过 256KB"));
  api.use("/me/contact-qrs/*", limitBody(CONTACT_QR_LIMIT, "二维码图片不能超过 1MB"));
  for (const path of ["/me", "/me/*", "/profiles/*"]) {
    api.use(path, async (c, next) => {
      c.header("Cache-Control", "no-store");
      await next();
    });
  }
}

function registerAccount(api: Hono, { account, home, signedIn, writer, accounts }: MeContext) {
  api.get("/me", async (c) => c.json(await home(await signedIn(c))));

  api.patch("/me", async (c) => {
    const userId = await writer(c);
    const { display_name: name } = await jsonBody(c, DisplayNameInput);
    await account(userId);
    await accounts.rename({ user_id: userId, display_name: name });
    return c.json(await home(userId));
  });
}

function registerWithdrawal(api: Hono, { writer, profile, home }: MeContext) {
  // 取消发布。读写已发布画像走 profile 模块。
  api.delete("/me/profile", async (c) => {
    const userId = await writer(c);
    await profile.unpublish({ user_id: userId });
    return c.json(await home(userId));
  });
}

function registerPublicProfile(api: Hono, context: MeContext) {
  const { viewerId, byHandle, access, book } = context;

  // ---- 别人打开的主页 ----
  api.get("/profiles/:handle", async (c) => {
    const viewer = await viewerId(c);
    const owner = await byHandle(c.req.param("handle"));
    const permission = await access(viewer, owner);
    if (!permission) throw new AppError("not_found", "没有这个主页");
    const { sameEvent, isOwner, publicPage, at } = permission;
    const version = visibleAvatarVersion(permission, owner.avatarUpdatedAt);
    // 联系方式：本人看全部；别人只看受众允许的，并留访问记录。
    // 联系方式服务连不上时主页照常打开，只是不显示联系方式。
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
      has_avatar: version !== null,
      avatar_version: version,
      published_at: at?.toISOString() ?? null,
      public_page: publicPage,
      contacts: visible,
      is_owner: isOwner,
    } satisfies PublicProfile);
  });
}

export function createMeModule(
  authenticate: MeAuthentication,
  /** 写接口只接受来自本站页面的请求 */
  origin: string,
  services: MeServices,
) {
  const context = createMeContext(authenticate, origin, services);
  const setAvatar = avatarWriter(context);
  const register: ApiModule = (api) => {
    registerLimits(api);
    registerAccount(api, context);
    registerAvatarChanges(api, context, setAvatar);
    registerContactQrs(api, context);
    registerAvatarReader(api, context);
    registerContacts(api, context);
    registerWithdrawal(api, context);
    registerPublicProfile(api, context);
  };
  return { register, setAvatar };
}
