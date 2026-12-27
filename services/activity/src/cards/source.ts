import { createHash } from "node:crypto";
import { redactMaterial } from "@jiaoji/server";
import type { ActivityCard, ActivityCardReference } from "@jiaoji/schema";
import type { CardInput, CardSnapshot } from "./snapshot";

export function publicText(text: string) {
  return redactMaterial(text)
    .replace(/https?:\/\/[^\s]+/giu, "[链接]")
    .replace(/(口令|验证码|密码|签到码)\s*[:：=是为]\s*[^\s，。]+/gu, "$1已隐藏");
}

export const endedAt = (deadline: string | null, snapshot: CardSnapshot) =>
  snapshot.ended || (deadline !== null && Date.parse(deadline) <= snapshot.now.getTime());

/** 配置版本不会随入队、改项目或公布名次递增。依据也要覆盖本人入场轮次和实际可见字段。
 * 该标识只用于比较，两次读取都必须重新查授权和板块状态。 */
export function sourceVersion({ view, snapshot }: CardInput, fields: unknown) {
  const admission = snapshot.members.admissions.get(snapshot.actor.userId);
  return createHash("sha256")
    .update(JSON.stringify([snapshot.event.id, view.id, view.version, admission, fields]))
    .digest("hex");
}

function referenceKey({ kind, activity_id, target_id, source_version }: ActivityCardReference) {
  return [kind, activity_id.toLowerCase(), target_id.toLowerCase(), source_version].join("/");
}

export function currentCards(items: ActivityCard[], references?: ActivityCardReference[]) {
  if (!references) return items;
  const requested = new Set(references.map(referenceKey));
  return items.filter((item) => requested.has(referenceKey(item)));
}
