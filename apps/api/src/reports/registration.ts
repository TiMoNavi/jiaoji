import type { ReportTable } from "@jiaoji/schema";
import { unavailable, type ReportSources, type Reconciliation, type SignupReport } from "./access";

type Member = SignupReport["members"][number];
type Directory = Awaited<ReturnType<ReportSources["signups"]["roster"]>>;

const states = new Map([
  ["active", "已入场"],
  ["pending", "待审批"],
  ["waitlisted", "候补"],
  ["left", "已退出"],
  ["removed", "已移出"],
]);
const duties = new Map([
  ["admin", "管理员"],
  ["staff", "工作人员"],
  ["judge", "评委"],
  ["guest", "嘉宾"],
]);

/** 只使用当次入场标识。不按同名、数组顺序、旧学号或上次进场记录猜人。 */
export function reconcile(source: Reconciliation) {
  const classes = new Map(
    source.classes.map((row) => [row.admission_id.toLowerCase(), row.class_name]),
  );
  if (classes.size !== source.classes.length) throw unavailable();
  const submitted = new Set(source.submitted.map((id) => id.toLowerCase()));
  return (admission?: string | null) => {
    if (!admission) return ["", ""];
    const id = admission.toLowerCase();
    const status = submitted.has(id) ? "已提交" : source.form_enabled ? "未提交" : "";
    return [classes.get(id) ?? "", status];
  };
}

export function enrolled({ members }: Directory) {
  const admissions = new Map<string, string>();
  const used = new Set<string>();
  for (const member of members) {
    if (member.role !== "member" || !member.admission_id) continue;
    const id = member.id.toLowerCase();
    const key = member.admission_id.toLowerCase();
    if (admissions.has(id) || used.has(key)) throw unavailable();
    admissions.set(id, key);
    used.add(key);
  }
  return admissions;
}

async function displayNames(identity: ReportSources["identity"], members: Member[]) {
  const names = new Map<string, string>();
  for (let offset = 0; offset < members.length; offset += 500) {
    const ids = members.slice(offset, offset + 500).map((person) => person.id);
    const { cards } = await identity.cards({ ids });
    for (const card of cards)
      if (card.status === "active") names.set(card.id.toLowerCase(), card.displayName);
  }
  return names;
}

function row(member: Member, displayName: string, legacy: boolean) {
  const state =
    legacy && member.state === "active" ? "已报名" : (states.get(member.state) ?? "未知");
  const time = member.joined_at ?? "";
  if (legacy) return [displayName, state, time];
  const roles = member.duties.flatMap((duty) => duties.get(duty) ?? []).join("、");
  return [displayName, state, roles, time];
}

export async function registrations(
  sources: ReportSources,
  event_id: string,
  name: string,
  source: Reconciliation,
): Promise<ReportTable> {
  const legacy = name === "报名名单";
  const { members } = await sources.signups.report({ event_id });
  const people = members.filter((member) => !member.organizer);
  const admissions = legacy
    ? new Map<string, string>()
    : enrolled(await sources.signups.roster({ event_id }));
  const names = await displayNames(sources.identity, people);
  const extra = reconcile(source);
  const rows = people.map((member) => {
    const id = member.id.toLowerCase();
    const cells = row(member, names.get(id) ?? "已注销", legacy);
    const current = member.state === "active" ? admissions.get(id) : null;
    return legacy ? cells : [...cells, ...extra(current)];
  });
  const columns = legacy
    ? ["昵称", "状态", "入场时间"]
    : ["姓名", "状态", "身份", "入场时间", "班级", "报名答卷"];
  return { name, columns, rows };
}
