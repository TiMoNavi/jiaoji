import {
  EventPeople,
  type InternalApi,
  type PROFILE_INTERNAL,
  type SIGNUP_DIRECTORY,
  type SIGNUP_INTERNAL,
} from "@jiaoji/schema";
import { AppError, httpGuards, uuidParam, type ApiModule, type Authenticate } from "@jiaoji/server";
import { log } from "@jiaoji/service-kit";
import { bodyLimit } from "hono/body-limit";

type Directory = {
  signups: InternalApi<typeof SIGNUP_DIRECTORY> &
    Pick<InternalApi<typeof SIGNUP_INTERNAL>, "standing">;
  profiles: Pick<InternalApi<typeof PROFILE_INTERNAL>, "publishedUserIds">;
};

const limit = bodyLimit({
  maxSize: 64 * 1024,
  onError: () => {
    throw new AppError("payload_too_large", "内容太长了");
  },
});

async function publications(
  { profiles }: Directory,
  items: { user_id: string }[],
  publicOnly: boolean,
) {
  if (!items.length) return new Set<string>();
  try {
    const ids = items.map((person) => person.user_id);
    const published = await profiles.publishedUserIds({ ids });
    return new Set(publicOnly ? published.public_ids : published.ids);
  } catch {
    log("warn", "暂时无法核对名单中的画像");
    return new Set<string>();
  }
}

async function people(
  directory: Directory,
  code: string,
  user_id: string | null,
): Promise<EventPeople> {
  const result = await directory.signups.people({ code, user_id });
  const { visibility, visible, total } = result;
  const insider = !!user_id && result.insider;
  if (!visible || (!insider && visibility !== "public"))
    return { visibility, visible: false, total, items: [] };
  if (!result.items.length) return { visibility, visible, total, items: [] };
  const published = await publications(directory, result.items, !insider);
  // 画像核对期间可能换场、重新入场或失去权限，降级结果也要复核。
  const latest = await directory.signups.people({ code, user_id, scope_only: true });
  if (
    !latest.visible ||
    latest.visibility !== visibility ||
    latest.insider !== result.insider ||
    !result.scope_revision ||
    latest.scope_revision !== result.scope_revision
  )
    throw new AppError("not_found", "名单权限已变化，请刷新活动页");
  const items = result.items.flatMap(({ user_id, ...person }) => {
    const has_profile = published.has(user_id);
    return insider || has_profile ? [{ ...person, has_profile }] : [];
  });
  return EventPeople.parse({ visibility, visible, total, items });
}

export function createDirectory(authenticate: Authenticate, origin: string, directory: Directory) {
  const { signedIn } = httpGuards(authenticate, origin);
  const visible = (code: string, userId: string | null) => people(directory, code, userId);
  async function members(user_id: string, event_id: string) {
    const { items } = await directory.signups.members({ user_id, event_id });
    if (!items.length) return [];
    const published = await publications(directory, items, false);
    // 常规身份查询允许已取消场次的创建者保留记录，管理员仅在已发布时有权。
    const { standing } = await directory.signups.standing({ event_id, user_id });
    if (standing?.role !== "organizer") throw new AppError("not_found", "活动不存在");
    return items.map((member) => ({ ...member, has_profile: published.has(member.user_id) }));
  }
  const register: ApiModule = (api) => {
    api.get("/invites/:code/people", limit, async (c) => {
      c.header("Cache-Control", "no-store");
      return c.json(await visible(c.req.param("code"), await authenticate(c.req.raw)));
    });
    api.get("/events/:id/members", limit, async (c) => {
      c.header("Cache-Control", "no-store");
      const user_id = await signedIn(c);
      const event_id = uuidParam(c, "id", "活动不存在");
      return c.json({ items: await members(user_id, event_id) });
    });
  };
  return { register, members, people: visible };
}
