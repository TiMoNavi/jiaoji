import { emptySession } from "./service";
import type { MatchSessions, SessionState } from "./service";

/** Redis 版会话状态：一天后过期；状态里只有 id、反馈和简卡文案，没有联系方式 */
export class RedisSessions implements MatchSessions {
  constructor(
    private readonly redis: {
      get(key: string): Promise<string | null>;
      set(key: string, value: string, options: { EX: number }): Promise<unknown>;
    },
  ) {}
  private key(id: string) {
    return `jiaoji:match:${id}`;
  }
  async get(id: string): Promise<SessionState> {
    const raw = await this.redis.get(this.key(id));
    return raw
      ? { ...emptySession(), ...(JSON.parse(raw) as Partial<SessionState>) }
      : emptySession();
  }
  async set(id: string, state: SessionState) {
    await this.redis.set(this.key(id), JSON.stringify(state), { EX: 24 * 60 * 60 });
  }
}
