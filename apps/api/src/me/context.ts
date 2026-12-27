import type {
  PROFILE_INTERNAL,
  CONTACT_INTERNAL,
  SIGNUP_INTERNAL,
  IDENTITY_INTERNAL,
  MATERIAL_INTERNAL,
  InternalApi,
} from "@jiaoji/schema";
import { Handle, type MyHome } from "@jiaoji/schema";
import { AppError, httpGuards, type UserCard } from "@jiaoji/server";
import type { Context } from "hono";

export type MeAuthentication = (request: Request) => Promise<string | null>;

export interface MeServices {
  contacts: InternalApi<typeof CONTACT_INTERNAL>;
  profiles: InternalApi<typeof PROFILE_INTERNAL>;
  identity: InternalApi<typeof IDENTITY_INTERNAL>;
  materials?: Pick<InternalApi<typeof MATERIAL_INTERNAL>, "avatarImage">;
  signups: Pick<InternalApi<typeof SIGNUP_INTERNAL>, "sharedEvent">;
  clock?: () => Date;
}

type Projection = "status" | "summary";

async function readPublication(
  profile: MeServices["profiles"],
  userId: string,
  projection: Projection,
) {
  const input = { user_id: userId };
  try {
    const row =
      projection === "summary"
        ? await profile.publishedSummary(input)
        : { ...(await profile.publishedAt(input)), pub_no: null, display_name: null };
    return {
      at: row?.at ?? null,
      customAvatar: row?.custom_avatar === true,
      publicPage: Boolean(row?.at) && row?.public_page === true,
      pubNo: row?.pub_no ?? null,
      displayName: row?.display_name ?? null,
    };
  } catch {
    // 本人仍可维护账号，其他读者不能凭上一次的发布状态访问。
    console.warn("画像服务不可用");
    return { at: null, customAvatar: true, publicPage: false, pubNo: null, displayName: null };
  }
}

function accountQueries(accounts: MeServices["identity"], profile: MeServices["profiles"]) {
  const publication = (userId: string, projection: Projection = "status") =>
    readPublication(profile, userId, projection);

  async function account(userId: string) {
    const { account: row } = await accounts.account({ user_id: userId });
    if (!row || row.status !== "active") throw new AppError("unauthorized", "请先登录");
    return row;
  }

  async function home(userId: string): Promise<MyHome> {
    const user = await account(userId);
    const published = await publication(userId);
    return {
      id: user.id,
      handle: user.handle,
      display_name: user.displayName,
      created_at: user.createdAt.toISOString(),
      providers: user.providers,
      has_avatar: Boolean(user.avatarUpdatedAt),
      avatar_version: user.avatarUpdatedAt?.getTime() ?? null,
      public_page: published.publicPage,
      share_path: published.publicPage && user.handle ? `/p/${user.handle}` : null,
      profile_published_at: published.at?.toISOString() ?? null,
    };
  }

  return { account, home, publication };
}

function profileAccess(
  accounts: MeServices["identity"],
  signups: MeServices["signups"],
  publication: ReturnType<typeof accountQueries>["publication"],
) {
  // 连不上活动服务时按“不同场”处理：只会看得更少，不会多看
  const sharesEvent = async (a: string, b: string) =>
    signups.sharedEvent({ a, b }).then(
      (result) => Boolean(result.event_id),
      () => {
        console.warn("活动服务不可用");
        return false;
      },
    );

  /** 摘要、头像和联系渠道共用发布和同场校验。 */
  async function access(viewer: string | null, owner: UserCard, projection: Projection = "status") {
    if (owner.status !== "active") return null;
    const published = await publication(owner.id, projection);
    if (viewer === owner.id) return { ...published, sameEvent: false, isOwner: true };
    if (!published.at) return null;
    const sameEvent = viewer ? await sharesEvent(viewer, owner.id) : false;
    if (!published.publicPage && !sameEvent) return null;
    return { ...published, sameEvent, isOwner: false };
  }

  async function byHandle(handle: string) {
    const parsed = Handle.safeParse(handle);
    if (!parsed.success) throw new AppError("not_found", "没有这个主页");
    const { card: row } = await accounts.byHandle({ handle: parsed.data });
    if (!row) throw new AppError("not_found", "没有这个主页");
    return row;
  }
  return { access, byHandle };
}

export function createMeContext(
  authenticate: MeAuthentication,
  origin: string,
  {
    contacts: book,
    profiles: profile,
    identity: accounts,
    materials,
    signups,
    clock = () => new Date(),
  }: MeServices,
) {
  async function viewerId(c: Context) {
    return authenticate(c.req.raw);
  }
  const queries = accountQueries(accounts, profile);
  return {
    accounts,
    materials,
    book,
    profile,
    clock,
    viewerId,
    account: queries.account,
    home: queries.home,
    ...profileAccess(accounts, signups, queries.publication),
    ...httpGuards(authenticate, origin),
  };
}

export type MeContext = ReturnType<typeof createMeContext>;
