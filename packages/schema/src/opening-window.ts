import { IsoDateTime } from "./common";
/** 空或旧场未填时随板块开关开放。 */
export const opening = IsoDateTime.nullable().optional();

export function orderedWindow({
  opens_at,
  closes_at,
}: {
  opens_at?: string | null;
  closes_at: string | null;
}) {
  return !opens_at || !closes_at || Date.parse(opens_at) < Date.parse(closes_at);
}
