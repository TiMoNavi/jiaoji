import type { BlockDescription, ReportSection, ReportTable } from "@jiaoji/schema";
import type { ActivityIntegration } from "../integration";
import { MODULES } from "../registry";
import type { Row, Snapshot } from "../service/types";
import { attendanceSources } from "./ledger";

type Reader = NonNullable<ActivityIntegration["attendance"]>;
type Summary = NonNullable<BlockDescription["reportSummary"]>;

/** 提供到场名单的板块可以采用不同的内部记录，只有声明读取方式的才纳入复盘。 */
export function attendanceReaders() {
  const readers = new Map<string, Reader>();
  for (const module of Object.values(MODULES)) {
    const source = attendanceSources.find((block) => block.kind === module.kind);
    const reader = module.attendance;
    if (!source || !reader || !reader.field.trim()) continue;
    if (reader.actions.every((name) => Object.hasOwn(source.actions, name)))
      readers.set(module.kind, reader);
  }
  return readers;
}

function validSummary(summary?: Summary): summary is Summary {
  const columns = summary?.columns;
  return (
    !!summary?.title.trim() &&
    columns?.length === 4 &&
    columns.every((label) => !!label && label.trim() === label) &&
    new Set(columns).size === columns.length
  );
}

function groupFor({ title, columns }: Summary) {
  const halls: string[][] = [];
  const unique = new Set<string>();
  let visits = 0;
  function add(name: string, label: string, people: readonly string[]) {
    for (const id of people) unique.add(id);
    visits += people.length;
    halls.push([name + ".csv", label, String(people.length), String(new Set(people).size)]);
  }

  function append(sections: ReportSection[], tables: ReportTable[]) {
    if (halls.length < 2) return;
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
  return { add, append };
}

export function attendanceOverview({ rows, members }: Snapshot) {
  const readers = attendanceReaders();
  const groups = new Map<string, ReturnType<typeof groupFor>>();
  function collect(board: Row, name: string, metrics: ReportSection["metrics"]) {
    const reader = readers.get(board.kind);
    const summary = attendanceSources.find((block) => block.kind === board.kind)?.reportSummary;
    if (!reader || !validSummary(summary)) return;
    const state = board.state as Record<string, unknown>;
    const { userIds } = reader.read(state[reader.field], members);
    const label = reader.label(board, rows);
    metrics.push({ label: "会场与环节", value: label });
    const group = groups.get(board.kind) ?? groupFor(summary);
    groups.set(board.kind, group);
    group.add(name, label, userIds);
  }
  function append(sections: ReportSection[], tables: ReportTable[]) {
    for (const group of groups.values()) group.append(sections, tables);
  }
  return { collect, append };
}
