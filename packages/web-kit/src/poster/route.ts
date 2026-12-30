import { ActivityKind, InviteCode, Uuid } from "@jiaoji/schema";

export type PosterTarget = { kind: ActivityKind; activity: string; target: string };

function uniqueId(params: URLSearchParams, key: string) {
  const values = params.getAll(key);
  return values.length === 1 ? Uuid.safeParse(values[0]).data?.toLowerCase() : undefined;
}

/** 没有标记时沿用普通导航，标记存在但内容异常时只能显示失效。 */
export function parsePosterTarget({
  search,
  hash,
}: Pick<Location, "search" | "hash">): PosterTarget | null | undefined {
  const params = new URLSearchParams(search);
  if (!params.has("poster")) return undefined;
  const activity = uniqueId(params, "activity");
  const target = uniqueId(params, "target");
  const kind = ActivityKind.safeParse(hash.slice(1)).data;
  if (
    !activity ||
    !target ||
    !kind ||
    params.getAll("poster").length !== 1 ||
    params.get("poster") !== "1" ||
    ["notice", "notice_event", "notice_version", "roster"].some((key) => params.has(key))
  )
    return null;
  return { activity, target, kind };
}

export function posterPath(code: string, { kind, activity, target }: PosterTarget) {
  const invite = InviteCode.parse(code);
  const params = new URLSearchParams({
    activity: Uuid.parse(activity),
    target: Uuid.parse(target),
    poster: "1",
  });
  return `/e/${invite}?${params}#${ActivityKind.parse(kind)}`;
}
