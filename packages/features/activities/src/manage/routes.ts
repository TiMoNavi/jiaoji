import type { CheckinSource, OnsitePeople, Person } from "@jiaoji/schema";

type Scan = { eventId: string; activityId: string; code: string; token: string };

export const validId = (id: string) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);

export function inviteCode(value: string | null) {
  return value && /^[2-9A-HJKMNP-Z]{6,8}$/.test(value) ? value : "";
}

export function scanFrom(query: Pick<URLSearchParams, "get">): Scan | null {
  const eventId = query.get("event") ?? "";
  const activityId = query.get("activity") ?? "";
  const token = query.get("t") ?? "";
  if (!validId(eventId) || !validId(activityId) || !/^[A-Za-z0-9_-]{1,64}$/.test(token))
    return null;
  return { eventId, activityId, token, code: inviteCode(query.get("code")) };
}

export function checkinUrl(origin: string, target: Scan) {
  const query = new URLSearchParams({
    event: target.eventId,
    activity: target.activityId,
    t: target.token,
    code: target.code,
  });
  return `${origin}/checkin?${query}`;
}

export function checkinSource(source?: CheckinSource | null, by?: "organizer" | "scan") {
  const labels: Record<CheckinSource, string> = {
    owner: "创建者补签",
    admin: "管理员补签",
    staff: "工作人员补签",
    manual: "人工补签",
    scan: "扫码签到",
  };
  return labels[source ?? (by === "scan" ? "scan" : "manual")];
}

export function receiptText(at: string, source?: CheckinSource | null) {
  const local = new Date(at).toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return [`签到成功（${local}）`, source && source !== "scan" ? checkinSource(source) : ""]
    .filter(Boolean)
    .join(" · ");
}

export function searchPeople<T extends Person & { checkin_ref?: string }>(
  items: T[],
  query: string,
) {
  const normalize = (s: string) => s.toLowerCase().replace(/\s/g, "");
  const term = normalize(query);
  const reference = term.replaceAll("-", "");
  return items.filter(
    (person) =>
      normalize(person.display_name).includes(term) ||
      !!(
        reference &&
        person.checkin_ref &&
        normalize(person.checkin_ref).replaceAll("-", "").includes(reference)
      ),
  );
}

export function deskPeople(
  list: OnsitePeople | undefined,
  kind: "tasks" | "checkin",
  records: ReadonlyMap<string, string>,
  filter: "all" | "confirmed" | "pending",
) {
  return (list?.items ?? []).filter(({ user_id }) => {
    if (kind === "tasks" && user_id === list?.self_id) return false;
    if (filter === "confirmed") return records.has(user_id);
    if (filter === "pending") return !records.has(user_id);
    return true;
  });
}
