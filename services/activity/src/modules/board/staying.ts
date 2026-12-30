import type { BoardState } from "./index";

export type SubmissionMembers = Pick<BoardState["entries"][string], "members" | "admissions">;

/** 旧作品只核对是否仍在场，新作品还要对上交件时的入场轮次。 */
export function stayingMembers(
  entry: SubmissionMembers,
  present: ReadonlyMap<string, unknown>,
  admissions: ReadonlyMap<string, string>,
) {
  return entry.members.filter((id) => {
    const admission = entry.admissions?.[id];
    return present.has(id) && (!admission || admission === admissions.get(id));
  });
}
