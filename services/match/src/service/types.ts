import type {
  EventContext,
  NeedView,
  PersonBrief,
  PersonCoverage,
  ProfileData,
} from "@jiaoji/schema";
import type { MatchCard } from "../types";
import type { ChatFn } from "../models";
import type { ExposureLedger } from "../pipeline";

/** 简卡里展示的公开信息；不含联系方式 */
export interface PersonProfile {
  id: string;
  name: string;
  handle?: string;
  tagline?: string;
  tags?: string[];
  page?: ProfileData;
}

export interface MatchData {
  /** 本场成员的匹配卡，不含读者本人。事实已按读者的权限裁剪，且允许引用 */
  members(eventId: string, viewerId: string): Promise<MatchCard[]>;
  /** 某人的匹配卡；读者看不到这个人时返回 null */
  card(eventId: string, viewerId: string, userId: string): Promise<MatchCard | null>;
  /** 读者自己的匹配卡；没有已发布的画像时返回 null */
  ownCard(eventId: string, viewerId: string): Promise<MatchCard | null>;
  profile(
    eventId: string,
    viewerId: string,
    userId: string,
    view?: "none" | "about" | "full",
  ): Promise<PersonProfile | null>;
  /** 限定范围找人时，范围里有哪些人；活动没开签到或组队时返回 null */
  pool(eventId: string, scope: "checked_in" | "no_team"): Promise<string[] | null>;
}

export interface RunRecord {
  id: string;
  query: string;
  /** 角度 id → 角度名 */
  angles: Record<string, string>;
  /** 这次理解出的目标和各角度的判断标准（“我理解的需求”用）；旧记录没有 */
  goal?: string;
  angleDefs?: NeedView["angles"];
  people: {
    id: string;
    angle: string;
    fit: "direct" | "partial" | "weak";
    coverage: PersonCoverage[];
  }[];
}

export interface SessionState {
  /** 用户自己说的自我介绍拆出来的事实（没有已发布画像时用） */
  asker?: MatchCard;
  known: string[];
  skipped: string[];
  interested: string[];
  /** 本次对话里出现过的人（简卡里展示过的），按出现顺序 */
  seen: string[];
  /** 用户的反馈提示，下次找人时带上 */
  hints: string[];
  runs: RunRecord[];
  drafts: { id: string; person: string; note: string }[];
  /** 最近一次推荐里每个人简卡上的理由等，回顾或再次展示时沿用 */
  briefs: Record<string, Partial<PersonBrief>>;
}

export interface MatchSessions {
  get(conversationId: string): Promise<SessionState>;
  set(conversationId: string, state: SessionState): Promise<void>;
}

export interface Owner {
  userId: string;
  conversationId: string;
}

export interface MatchServiceOptions {
  data: MatchData;
  chat: ChatFn;
  sessions: MatchSessions;
  /** 这个读者此刻在哪场活动里 */
  resolveEvent: (owner: { userId: string; conversationId?: string }) => Promise<string | undefined>;
  /** 活动主题和推荐目标传给找人 AI 使用。 */
  eventContext?: (eventId: string) => Promise<EventContext | null>;
  now?: () => number;
  random?: () => number;
  /** 召回候选上限，默认 50 */
  recallLimit?: number;
  /** 曝光账本；多实例部署要传共用的（exposure-redis.ts） */
  exposure?: (at: number) => ExposureLedger;
}

export type FindScope = "all" | "checked_in" | "no_team";
