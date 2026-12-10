/**
 * 访问者与模块读接口（08 第 3 节；07 第 1 节；11 第 5 节）。
 * 只定义类型；实现分别在 21（ProfileRead）、30（EventRead，之前用 mocks 中的桩）。
 */
import { z } from "zod";
import type { AiUse, LensKind } from "./common";
import { Uuid, ViewerKind } from "./common";
import type { EventContext } from "./lens";
import type { Fact } from "./fact";
import type { ProfileData } from "./profile-data";

/**
 * 访问者。eventId 是“通过哪场活动的入口访问”（/e/{event}/p/{handle}）；
 * 只有经由该活动的上下文，才能看到该活动的 event 事实（07 第 1 节）。
 */
export const Viewer = z
  .object({
    kind: ViewerKind,
    userId: Uuid.optional(),
    eventId: Uuid.optional(),
  })
  .meta({ id: "Viewer" });
export type Viewer = z.infer<typeof Viewer>;

/** 读取目的：display = 页面展示（只看受众）；其余为 AI 用途（还要看 ai_use） */
export type ReadPurpose = "display" | AiUse;

export interface ProfileFactsQuery {
  owner: string;
  purpose: ReadPurpose;
  viewer?: Viewer;
  eventId?: string;
}

/** 画像模块对外的读接口。推荐模块只能通过它取数，不直连画像的表 */
export interface ProfileRead {
  facts(query: ProfileFactsQuery): Promise<Fact[]>;
  /** 按访问者裁剪后的已发布画像 */
  published(owner: string, viewer: Viewer): Promise<ProfileData | null>;
}

/** 活动模块对外的读接口。30 完成前，画像相关任务用 mocks 中的桩 */
export interface EventRead {
  context(eventId: string): Promise<EventContext | null>;
  isMember(eventId: string, userId: string): Promise<boolean>;
  lensOf(eventId: string): Promise<LensKind | null>;
}
