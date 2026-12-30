import type { BoardState } from "./index";

export type SubmissionMembers = Pick<BoardState["entries"][string], "members" | "admissions">;

export function belongs(
  entry: SubmissionMembers,
  id: string,
  admissions: ReadonlyMap<string, string>,
) {
  const admission = entry.admissions?.[id];
  return !admission || admission === admissions.get(id);
}

/** 旧作品只核对是否仍在场，新作品还要对上交件时的入场轮次。 */
export function stayingMembers(
  entry: SubmissionMembers,
  present: ReadonlyMap<string, unknown>,
  admissions: ReadonlyMap<string, string>,
) {
  return entry.members.filter((id) => present.has(id) && belongs(entry, id, admissions));
}
