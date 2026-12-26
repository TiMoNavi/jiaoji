import type {
  PROFILE_INTERNAL,
  CONTACT_INTERNAL,
  SIGNUP_INTERNAL,
  IDENTITY_INTERNAL,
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
  signups: Pick<InternalApi<typeof SIGNUP_INTERNAL>, "sharedEvent">;
  clock?: () => Date;
}

function accountQueries(accounts: MeServices["identity"], profile: MeServices["profiles"]) {
  // 画像服务连不上时主页照常打开，只是看不到发布时间
  const publishedAt = (userId: string) =>
    profile.publishedAt({ user_id: userId }).then(
      (result) => result.at,
      (error: unknown) => {
        console.warn("画像服务不可用", error);
        return null;
      },
    );

  async function account(userId: string) {
    const { account: row } = await accounts.account({ user_id: userId });
    if (!row || row.status !== "active") throw new AppError("unauthorized", "请先登录");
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

  return { account, home, publishedAt };
}

function profileAccess(accounts: MeServices["identity"], signups: MeServices["signups"]) {
  // 连不上活动服务时按“不同场”处理：只会看得更少，不会多看
  const sharesEvent = async (a: string, b: string) =>
    signups.sharedEvent({ a, b }).then(
      (result) => result.event_id !== null,
      (error: unknown) => {
        console.warn("活动服务不可用", error);
        return false;
      },
    );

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
  return { sharesEvent, canSee, byHandle };
}

export function createMeContext(
  authenticate: MeAuthentication,
  origin: string,
  {
    contacts: book,
    profiles: profile,
    identity: accounts,
    signups,
    clock = () => new Date(),
  }: MeServices,
) {
  async function viewerId(c: Context) {
    return authenticate(c.req.raw);
  }
  return {
    accounts,
    book,
    profile,
    clock,
    viewerId,
    ...accountQueries(accounts, profile),
    ...profileAccess(accounts, signups),
    ...httpGuards(authenticate, origin),
  };
}

export type MeContext = ReturnType<typeof createMeContext>;
