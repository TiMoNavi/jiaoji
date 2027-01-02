import { AppError } from "@jiaoji/server";
import { findBlock } from "@jiaoji/schema";

/** 旧配置没有开放时间。只信服务时钟，损坏的时间与未到时间一样不放行。 */
export function isUpcoming(config: unknown, now: Date) {
  if (!config || typeof config !== "object" || !("opens_at" in config)) return false;
  const start = config.opens_at;
  if (start === null || start === undefined) return false;
  return typeof start !== "string" || !(Date.parse(start) <= now.getTime());
}

export function assertOpened({ config, now }: { config: unknown; now: Date }, title: string) {
  if (isUpcoming(config, now)) {
    throw new AppError("conflict", `${title}尚未开放，请到开放时间再试`);
  }
}

export function openingChanged(before?: string | null, after?: string | null) {
  const time = (value?: string | null) => (value ? Date.parse(value) : null);
  return time(before) !== time(after);
}

/** 后台专用板块不出现在参加者入口、首页或助手的可用清单中。 */
export function hasMemberPage(kind: string) {
  const block = findBlock(kind);
  return !!block && block.engine !== "automation" && block.pages.includes("member");
}

/** 比赛工具本身能说明尚未开放，其余板块的操作指引只在到点后提供。 */
export function availableToAssistant(kind: string, config: unknown, now: Date) {
  return (
    hasMemberPage(kind) &&
    (findBlock(kind)?.assistantBeforeOpening === true || !isUpcoming(config, now))
  );
}
