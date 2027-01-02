import type {
  ACTIVITY_INTERNAL,
  CONTACT_INTERNAL,
  SIGNUP_INTERNAL,
  IDENTITY_INTERNAL,
  InternalApi,
  MATCH_INTERNAL,
  PROFILE_INTERNAL,
  ROSTER_INTERNAL,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { log } from "@jiaoji/service-kit";

export interface ReportSources {
  signups: Pick<InternalApi<typeof SIGNUP_INTERNAL>, "standing" | "report" | "roster">;
  identity: Pick<InternalApi<typeof IDENTITY_INTERNAL>, "cards">;
  profiles: Pick<InternalApi<typeof PROFILE_INTERNAL>, "publishedUserIds">;
  contacts: Pick<InternalApi<typeof CONTACT_INTERNAL>, "introductions">;
  activities: Pick<InternalApi<typeof ACTIVITY_INTERNAL>, "report">;
  rosters: Pick<InternalApi<typeof ROSTER_INTERNAL>, "summary" | "reconciliation">;
  match?: Pick<InternalApi<typeof MATCH_INTERNAL>, "feedbackSummary">;
}
export type Actor = { event_id: string; user_id: string };
export type ActivityReport = Awaited<ReturnType<ReportSources["activities"]["report"]>>;
export type SignupReport = Awaited<ReturnType<ReportSources["signups"]["report"]>>;
export type Reconciliation = Awaited<ReturnType<ReportSources["rosters"]["reconciliation"]>>;

export const unavailable = () => new AppError("unavailable", "暂时无法核对本场数据，请稍后重试");

export async function requireManager(sources: ReportSources, actor: Actor) {
  const { standing } = await sources.signups.standing(actor);
  if (!standing) throw new AppError("not_found", "活动不存在");
  if (standing.role !== "organizer") throw new AppError("forbidden", "只有主办方能看统计");
}

export async function authorized<T>(sources: ReportSources, actor: Actor, read: () => Promise<T>) {
  try {
    await requireManager(sources, actor);
    const result = await read();
    // 汇总和导出有多个跨服务请求。期间撤掉管理权的用户不应接到之前查出的记录。
    await requireManager(sources, actor);
    return result;
  } catch (error) {
    if (
      error instanceof AppError &&
      ["unauthorized", "forbidden", "gone", "not_found"].includes(error.code)
    )
      throw error;
    throw unavailable();
  }
}

export async function optional<T>(source: string, read: () => Promise<T>) {
  try {
    return await read();
  } catch {
    log("warn", "统计来源暂时不可用", { source });
    return null;
  }
}
