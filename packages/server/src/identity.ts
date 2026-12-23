/** 别的服务用账号接口的几种常见样子。本进程和远程实现都走内部接口契约。 */
import type { IDENTITY_INTERNAL, InternalApi } from "@jiaoji/schema";

export interface UserCard {
  id: string;
  displayName: string;
  handle: string | null;
  ageBand: string;
  status: string;
  avatarUpdatedAt: Date | null;
}

type CardApi = Pick<
  InternalApi<typeof IDENTITY_INTERNAL>,
  "cards" | "byHandle" | "defaultMatchConsent"
>;

/** 把内部接口包成按人取名片的样子；本进程和远程实现都走它 */
export function identityDirectory(api: CardApi) {
  return {
    card: async (id: string): Promise<UserCard | null> =>
      (await api.cards({ ids: [id] })).cards[0] ?? null,
    byHandle: async (handle: string): Promise<UserCard | null> =>
      (await api.byHandle({ handle })).card,
    async defaultMatchConsent(userId: string, at: Date): Promise<void> {
      await api.defaultMatchConsent({ user_id: userId, at });
    },
  };
}
export type IdentityDirectory = ReturnType<typeof identityDirectory>;

/** 一批账号的名片，按编号取。其他模块只需要这个能力时注入它 */
export type CardReader = (ids: string[]) => Promise<Map<string, UserCard>>;

export function cardReader(api: Pick<InternalApi<typeof IDENTITY_INTERNAL>, "cards">): CardReader {
  return async (ids) => {
    if (!ids.length) return new Map();
    return new Map((await api.cards({ ids })).cards.map((card) => [card.id, card]));
  };
}

/** 按 Cookie 认人：持有会话的是 identity 服务时用它 */
export function remoteSession(api: Pick<InternalApi<typeof IDENTITY_INTERNAL>, "authenticate">) {
  return async (request: Request): Promise<string | null> => {
    const cookie = request.headers.get("Cookie") ?? "";
    return cookie ? (await api.authenticate({ cookie })).user_id : null;
  };
}
