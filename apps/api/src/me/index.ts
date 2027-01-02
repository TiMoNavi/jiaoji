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
import { registerContactReader } from "./contact-reader";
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

async function authorizedSummary(context: MeContext, viewer: string | null, handle: string) {
  const owner = await context.byHandle(handle);
  const permission = await context.access(viewer, owner, "summary");
  if (!permission || !owner.handle) throw new AppError("not_found", "没有这个主页");
  return { owner, handle: owner.handle, permission };
}

async function visibleContacts(
  book: MeContext["book"],
  viewer: string | null,
  owner: string,
  sameEvent: boolean,
): Promise<() => Promise<PublicProfile["contacts"]>> {
  const empty = async () => [];
  try {
    const { items, revision } = await book.visibleTo({
      viewer_id: viewer,
      owner_id: owner,
      same_event: sameEvent,
    });
    if (!viewer || !items.length || !revision) return empty;
    // 分批更新时，旧服务没有末次复核能力，正文仍可打开，摘要不交付联系方式。
    return async () => {
      const check = { viewer_id: viewer, owner_id: owner, revision };
      try {
        if (!(await book.confirmRead(check)).valid) return [];
        return items.map(({ kind, label, value }) => ({ kind, label, value }));
      } catch {
        console.warn("暂时无法确认联系方式，请稍后重新查看。");
        return [];
      }
    };
  } catch {
    console.warn("联系方式服务不可用");
    return empty;
  }
}

function registerPublicProfile(api: Hono, context: MeContext) {
  api.get("/profiles/:handle", async (c) => {
    const viewer = await context.viewerId(c);
    const path = c.req.param("handle");
    const initial = await authorizedSummary(context, viewer, path);
    const confirmContacts = await visibleContacts(
      context.book,
      viewer,
      initial.owner.id,
      initial.permission.sameEvent,
    );
    // 查联系方式期间可能改名、撤回、退场或注销。不同归属、版本和受众的数据不能拼在一起。
    const { owner, handle, permission } = await authorizedSummary(context, viewer, path);
    if (
      (await context.viewerId(c)) !== viewer ||
      handle !== initial.handle ||
      owner.id !== initial.owner.id ||
      permission.pubNo !== initial.permission.pubNo ||
      permission.sameEvent !== initial.permission.sameEvent ||
      permission.publicPage !== initial.permission.publicPage
    ) {
      throw new AppError("not_found", "没有这个主页");
    }
    const version = visibleAvatarVersion(permission, owner.avatarUpdatedAt);
    return c.json({
      handle,
      display_name: permission.displayName ?? "个人主页",
      has_avatar: version !== null,
      avatar_version: version,
      published_at: permission.at?.toISOString() ?? null,
      public_page: permission.publicPage,
      contacts: await confirmContacts(),
      is_owner: permission.isOwner,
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
    registerContactReader(api, context);
    registerAvatarReader(api, context);
    registerContacts(api, context);
    registerWithdrawal(api, context);
    registerPublicProfile(api, context);
  };
  return { register, setAvatar };
}
