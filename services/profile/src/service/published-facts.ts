import { AI_USES, AUDIENCE_RANK, type Fact } from "@jiaoji/schema";
import type { factRevisions } from "../db";
import type { FactRow } from "../model";

type SavedPermissions = {
  audience: Fact["audience"] | null;
  aiUse: string[] | null;
};

/** 收紧立即生效，放宽需要重新发布。旧记录没有保存授权时不推定公开。 */
export function releasedPermissions(current: FactRow, saved: SavedPermissions) {
  const previous = saved.audience ?? "owner";
  const audience =
    AUDIENCE_RANK[current.audience] > AUDIENCE_RANK[previous] ? current.audience : previous;
  const aiUse = AI_USES.filter((use) => current.aiUse.includes(use) && saved.aiUse?.includes(use));
  return { audience, aiUse };
}

export function releasedRevision(
  current: FactRow,
  rev: number,
  saved?: typeof factRevisions.$inferSelect,
) {
  if (current.status === "withdrawn") return null;
  if (current.rev === rev && current.status !== "confirmed") return null;
  // 缺历史修订时不能用改过的草稿代替发布版本。
  if (current.rev !== rev && (saved?.text == null || saved.data == null)) return null;
  return {
    text: saved?.text ?? current.text,
    data: saved?.data ?? current.data,
    ...releasedPermissions(current, saved ?? current),
  };
}
