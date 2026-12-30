import {
  findBlock,
  type CheckinConfig,
  type ReportSection,
  type ReportTable,
  type ScheduleConfig,
} from "@jiaoji/schema";
import type { CheckinState } from "../modules/checkin";
import type { Row, Snapshot } from "../service/types";
import { attendanceSources, currentAttendees } from "./ledger";

/** 只取本场已连接的日程项。讲者、资料与收藏者都不属于签到信息。 */
export function sessionLabel(board: Row, rows: Row[]) {
  const itemId = (board.config as CheckinConfig).item_id;
  if (!board.links.sessions && !itemId) {
    const gates = rows.filter((row) => row.kind === board.kind && !row.links.sessions);
    const index = gates.findIndex((row) => row.id === board.id);
    return gates.length > 1 && index >= 0 ? `整场活动 · 第 ${index + 1} 处签到` : "整场活动";
  }
  const schedule = rows.find(
    (row) => row.id === board.links.sessions && findBlock(row.kind)?.provides.includes("sessions"),
  );
  const item = (schedule?.config as ScheduleConfig | undefined)?.items.find(
    (row) => row.id === itemId,
  );
  if (!item) return "尚未选择环节";
  return [item.track, item.title, item.location].filter(Boolean).join(" · ");
}

export function attendanceOverview({ rows, members }: Snapshot) {
  const halls: string[][] = [];
  let summary: { title: string; columns: readonly string[] } | undefined;
  const unique = new Set<string>();
  let visits = 0;
  function collect(board: Row, name: string, metrics: ReportSection["metrics"]) {
    const source = attendanceSources.find((block) => block.kind === board.kind);
    if (!source?.reportSummary) return;
    summary = source.reportSummary;
    const session = sessionLabel(board, rows);
    const label =
      !board.links.sessions && board.title !== source.title
        ? board.title + " · " + session
        : session;
    const { present } = board.state as CheckinState;
    const people = currentAttendees(present, members);
    for (const id of people) unique.add(id);
    visits += people.length;
    metrics.push({ label: "会场与环节", value: label });
    halls.push([name + ".csv", label, String(people.length), String(people.length)]);
  }

  function append(sections: ReportSection[], tables: ReportTable[]) {
    if (halls.length < 2 || !summary) return;
    const { title, columns } = summary;
    const metrics = [
      { label: "总签到人次", value: String(visits) },
      { label: "到场人数（去重）", value: String(unique.size) },
    ];
    sections.push({ title, metrics });
    tables.push({
      name: title,
      columns: [...columns],
      rows: [...halls, ["", "所有签到合计", String(visits), String(unique.size)]],
    });
  }
  return { collect, append };
}
