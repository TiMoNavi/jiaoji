import { ActivityKind, findBlock, Uuid, type MemberHome } from "@jiaoji/schema";
import { moduleFor, slotFor, slotId, visibleSlot, widgetOpen } from "./entries";
import type { Panel } from "./navigation";

function uniqueId(params: URLSearchParams, key: string) {
  const values = params.getAll(key);
  return values.length === 1 ? Uuid.safeParse(values[0]).data?.toLowerCase() : undefined;
}

function posterDestination(home: MemberHome, key: Panel, params: URLSearchParams) {
  const activity = uniqueId(params, "activity");
  const target = uniqueId(params, "target");
  const kind = ActivityKind.safeParse(key).data;
  const entry = activity && slotFor(home, key, activity);
  const policy = moduleFor(key);
  const valid =
    params.getAll("poster").length === 1 &&
    params.get("poster") === "1" &&
    !["notice", "notice_event", "notice_version"].some((key) => params.has(key)) &&
    policy?.poster;
  if (
    !valid ||
    !target ||
    !kind ||
    !entry ||
    !entry.activity ||
    entry.activity.activity_id.toLowerCase() !== activity ||
    entry.activity.kind !== kind ||
    entry.status !== entry.activity.status ||
    !visibleSlot(entry) ||
    entry.status === "upcoming" ||
    (entry.status === "blocked" &&
      (!policy.viewPosterWhenBlocked || !entry.activity.actions.includes("view")))
  )
    return { status: "expired" as const };
  return { status: "activity" as const, kind, id: activity, exit: false };
}

/** 指定实例失效时不选同类的另一个。旧版二级链接和本人退出保留各自的权限检查。 */
export function destination(home: MemberHome, key: Panel, search: string) {
  const params = new URLSearchParams(search);
  if (params.has("poster")) return posterDestination(home, key, params);
  const block = findBlock(key);
  if (!block) return { status: "page" as const };
  const id = uniqueId(params, "activity");
  const closed = { status: "closed" as const };
  if (params.has("activity") && !id) return closed;
  if (block.engine === "widget") {
    if (!widgetOpen(home, key, id)) return closed;
    return {
      status: "widget" as const,
      kind: block.kind,
      id: id ?? slotFor(home, key)?.instance_id,
    };
  }
  const kind = ActivityKind.safeParse(key).data;
  if (!kind) return closed;
  const slot = slotFor(home, key, id);
  const fallback = slotFor(home, key);
  if ((slot ?? fallback)?.status === "unavailable") return { status: "retry" as const };
  if (slot && visibleSlot(slot) && slot.activity)
    return { status: "activity" as const, kind, id: slotId(slot), exit: false };
  if (id && moduleFor(kind)?.exitAfterClosure)
    return { status: "activity" as const, kind, id, exit: true };
  if (id && !home.secondary && !home.entrances && fallback && visibleSlot(fallback))
    return { status: "activity" as const, kind, id, exit: false };
  return closed;
}
