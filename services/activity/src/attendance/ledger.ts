import { ACTIVITY_BLOCKS, type EventRole } from "@jiaoji/schema";

/** 签到台声明提供到场名单，并按同一份入场记录导出明细与汇总。 */
export const attendanceSources = ACTIVITY_BLOCKS.filter(
  (block) => block.provides.includes("attendees") && block.reportSummary,
);

interface RecordForExport {
  at: string;
  admissionId?: string;
  method: string;
}

interface Participant {
  userId: string;
  admissionId: string | null;
  at: string;
  method: string;
  status: "已签到" | "未签到" | "历史签到，入场待核实";
}

interface AttendanceSource {
  members: () => Promise<ReadonlyMap<string, EventRole>>;
  names: (ids: string[]) => Promise<ReadonlyMap<string, string>>;
  admissions: ReadonlyMap<string, string>;
}

export const confirmed = (
  entry: { admissionId?: string },
  admissionId: string | undefined,
): boolean => Boolean(admissionId && admissionId === entry.admissionId);

/** 各场次的有效到场与复盘分母共用条件，旧轮次、缺轮次和已离场的记录不计入。 */
export function currentAttendees(
  present: Record<string, { admissionId?: string }>,
  members: { roles: ReadonlyMap<string, EventRole>; admissions: ReadonlyMap<string, string> },
) {
  return Object.keys(present).filter(
    (id) =>
      members.roles.get(id) === "member" && confirmed(present[id]!, members.admissions.get(id)),
  );
}

function participant(
  userId: string,
  admissionId: string | undefined,
  entry: RecordForExport | undefined,
): Participant {
  const missing = !entry || (entry.admissionId && entry.admissionId !== admissionId);
  if (missing)
    return { userId, admissionId: admissionId ?? null, at: "", method: "", status: "未签到" };
  const matched = confirmed(entry, admissionId);
  return {
    userId,
    admissionId: matched ? (admissionId ?? null) : null,
    at: entry.at,
    method: entry.method,
    status: matched ? "已签到" : "历史签到，入场待核实",
  };
}

function order(a: Participant, b: Participant) {
  return (
    Number(!a.at) - Number(!b.at) || a.at.localeCompare(b.at) || a.userId.localeCompare(b.userId)
  );
}

/** 导出包括尚未签到的人。不要把旧轮次的时间、补签方式或当前班级填到另一轮。 */
export async function signInReport(
  { members, admissions, names }: AttendanceSource,
  columns: readonly string[],
  record: (userId: string) => RecordForExport | undefined,
) {
  const people = [...(await members())]
    .filter(([, role]) => role === "member")
    .map(([id]) => participant(id, admissions.get(id), record(id)))
    .sort(order);
  const cards = await names(people.map((person) => person.userId));
  const present = people.filter((person) => person.status === "已签到").length;
  return {
    metrics: [{ label: "已签到", value: `${present} / ${people.length}` }],
    table: {
      columns: [...columns],
      admission_ids: people.map((person) => person.admissionId),
      rows: people.map((person) => [
        cards.get(person.userId) ?? "已注销",
        person.at,
        person.method,
        person.status,
      ]),
    },
  };
}
