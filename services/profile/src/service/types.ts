import type { Db } from "@jiaoji/db";
import type { builderSessions } from "../db";
import type { Conversations, IdentityDirectory } from "@jiaoji/server";
import type {
  EventContext,
  FILE_INTERNAL,
  InternalApi,
  LayoutNode,
  MATERIAL_INTERNAL,
  ProposeResult,
  SIGNUP_INTERNAL,
} from "@jiaoji/schema";
import type { FactRow } from "../model";
import type { InterviewEvent } from "./event";

export type DraftTransaction = Db;

export type SessionRow = typeof builderSessions.$inferSelect;

export interface Card {
  id: string;
  type: "ask" | "confirm" | "preview" | "contact" | "upload";
  at: string;
  stage: string;
  /** 仅存服务端，防止旧卡片被带到另一场或下一次入场。 */
  interview?: { id: string; admission: string } | null;
  /** ask：本人点过的选项 */
  answered?: string[];
  /** 仅供服务器核对口头确认，不随卡片返回给前端。 */
  review?: { conversationId: string; previousMessages: number; revisions?: Record<string, number> };
  [key: string]: unknown;
}

export interface ProposeContext {
  /** ai：模型的调用；user：本人在界面上的操作（不受“本人改过的不能被 AI 改回去”的限制） */
  actor: "ai" | "user";
  runId?: string;
  conversationId?: string;
  turn?: number;
  /** 本人在这场对话里发过的话（已去掉联系方式），用来核对 quote；null = 无法核对，保留为待确认 */
  userTexts?: () => Promise<string[] | null>;
  /** 本人最近一次发消息的时间，用来判断“卡片之后他回过话” */
  latestUserAt?: () => Promise<Date | null>;
  /** 阶段自动推进时通知前端 */
  onStage?: (from: string, to: string) => Promise<void> | void;
}

export interface ServiceOptions {
  conversations: Conversations;
  /** 账号名片和推荐授权归 identity */
  identity: IdentityDirectory;
  materials: Pick<InternalApi<typeof MATERIAL_INTERNAL>, "texts" | "digest"> &
    Partial<Pick<InternalApi<typeof MATERIAL_INTERNAL>, "avatarImage">>;
  files?: Pick<InternalApi<typeof FILE_INTERNAL>, "savePhoto" | "checkPhotos" | "readPhoto">;
  clock?: () => Date;
  signups?: Partial<Pick<InternalApi<typeof SIGNUP_INTERNAL>, "standing" | "activeMembers">>;
  /** 这位用户当前该用的活动（没有在会话里指定时） */
  defaultEvent?: (userId: string) => Promise<string | null>;
  eventContext?: (eventId: string) => Promise<EventContext | null>;
}

export class OpError extends Error {
  constructor(
    public readonly code: ProposeResult["rejected"][number]["code"],
    message: string,
  ) {
    super(message);
  }
}

export interface Draft {
  rev: number;
  template: string;
  theme: Record<string, unknown>;
  nodes: LayoutNode[];
  rows: Map<string, FactRow>;
  changed: Map<string, FactRow>;
  layoutChanged: boolean;
  selection?: InterviewEvent;
  preserved?: { index: number; node: LayoutNode }[];
}
