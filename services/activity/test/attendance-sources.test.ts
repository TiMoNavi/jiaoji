import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import type { ReportTable } from "@jiaoji/schema";
import { expect, it, vi } from "vitest";
import { createAttendance } from "../src/attendance";
import { attendanceOverview } from "../src/attendance/boards";
import { activities } from "../src/db";
import { presetRows } from "../src/presets/definitions";
import type { Row } from "../src/service/types";
import type * as Ledger from "../src/attendance/ledger";
import type * as Registry from "../src/registry";
import { conference, guest, owner, peer } from "./fixtures/conference";

vi.mock("../src/attendance/ledger", async (load) => {
  const original = await load<typeof Ledger>();
  const base = original.attendanceSources[0]!;
  const extra = (kind: string, columns: string[]) => ({
    ...base,
    kind,
    title: "入馆",
    actions: { count: ["member"] },
    reportSummary: { title: "到场小结", columns },
  });
  return {
    ...original,
    attendanceSources: [
      ...original.attendanceSources,
      extra("entry_counter", ["明细", "地点", "入馆人次", "入馆人数"]),
      extra("without_reader", ["地点", "人数"]),
      extra("short_columns", ["地点", "人数"]),
      extra("duplicate_columns", ["地点", "人数", "地点", "人数"]),
    ],
  };
});

vi.mock("../src/registry", async (load) => {
  const original = await load<typeof Registry>();
  const attendance = {
    field: "scans",
    actions: ["count"],
    read(scans: unknown) {
      if (!Array.isArray(scans)) throw new Error("没有按本模块指定的字段读取");
      return { recorded: scans.length > 0, userIds: scans };
    },
    label: (row: Row) => row.title,
  };
  const extra = (kind: string) => ({ kind, attendance });
  return {
    ...original,
    MODULES: {
      ...original.MODULES,
      entry_counter: extra("entry_counter"),
      without_reader: { kind: "without_reader" },
      short_columns: extra("short_columns"),
      duplicate_columns: extra("duplicate_columns"),
    },
  };
});

function source(eventId: string, kind: string, records: string[]) {
  const gate = presetRows(eventId, "academic")[1]!;
  return { ...gate, kind, title: "馆内", links: {}, state: { scans: records } };
}

it("另一到场来源的扫描数组不混入签到汇总，未声明读取方式或列不合规不组表", () => {
  const id = randomUUID();
  const gate = presetRows(id, "academic")[1]!;
  const rows = [gate, { ...gate, id: randomUUID() }];
  for (const kind of ["entry_counter", "without_reader", "short_columns", "duplicate_columns"])
    rows.push(source(id, kind, [guest]), source(id, kind, [guest, peer]));
  const overview = attendanceOverview({
    rows,
    actor: { userId: owner, role: "organizer", participant: false, onsite: true },
    members: { roles: new Map(), admissions: new Map() },
  });
  for (const row of rows) overview.collect(row, row.title, []);
  const tables: ReportTable[] = [];
  overview.append([], tables);
  expect(tables.map((table) => table.name)).toEqual(["签到汇总", "到场小结"]);
  expect(tables[0]!.rows.at(-1)?.slice(-2)).toEqual(["0", "0"]);
  expect(tables[1]!.rows.at(-1)?.slice(-2)).toEqual(["3", "2"]);
  for (const table of tables)
    expect(table.rows.every((row) => row.length === table.columns.length)).toBe(true);
});

it("复盘按各自声明的字段查询并去重，没有读取方式的板块不贡献名单", async () => {
  const storage = await createTestDb();
  try {
    const db = storage.db as unknown as Db;
    const room = conference(db);
    await room.mark(owner, (await room.checkin()).id, guest);
    await db
      .insert(activities)
      .values([
        source(room.id, "without_reader", [owner]),
        source(room.id, "entry_counter", [guest, peer]),
      ]);
    const reader = createAttendance(db, room.signups, { gates: async () => room.gates });
    expect(await reader.attendance({ event_id: room.id })).toEqual({
      enabled: true,
      user_ids: [guest, peer].sort(),
    });
  } finally {
    await storage.pg.close();
  }
}, 60_000);
