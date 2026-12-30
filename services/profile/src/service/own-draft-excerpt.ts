import type { Db } from "@jiaoji/db";
import { canSee, usableFor } from "@jiaoji/policy";
import type { OwnDraftExcerpt } from "@jiaoji/schema";
import { AppError, draftReference, type PublishedFact } from "@jiaoji/server";
import { releasedPeople } from "./evidence-reader";
import type { MatchAccess } from "./match-reader";
import { publicationStatus } from "./publication-status";

function available({ policy, text }: PublishedFact) {
  return (
    !policy.eventId &&
    canSee({ kind: "member" }, { sharedEvent: false }, policy) &&
    usableFor("build", policy, { matchConsent: false }) &&
    policy.aiUse.includes("match_cite") &&
    draftReference(text)
  );
}

/** 仅对本人已勾选的请求执行。读当前发布版及历次权限交集，不读队友或画像草稿。 */
export async function ownDraftExcerpt(
  db: Db,
  access: MatchAccess,
  id: string,
): Promise<OwnDraftExcerpt> {
  const userId = id.toLowerCase();
  const account = await access.identity?.cards({ ids: [userId] });
  if (!account?.cards.some((card) => card.id === userId && card.status === "active"))
    throw new AppError("forbidden", "请核对当前登录账号");
  const current = (await releasedPeople(db, [userId])).get(userId);
  if (!current) return null;
  const lines = current.facts
    .filter(available)
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((f) => f.text.trim());
  const text = [...new Set(lines)].reduce((value, line) => {
    const next = value ? value + "\n" + line : line;
    return next.length <= 1000 ? next : value;
  }, "");
  if (!text || !draftReference(text)) return null;
  const latest = await publicationStatus(db, userId);
  if (latest?.pubNo !== current.pubNo || latest.draftRev !== current.draftRev)
    throw new AppError("conflict", "画像已变化，请重新核对");
  return { revision: String(current.pubNo), text };
}
