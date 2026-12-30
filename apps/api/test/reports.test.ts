/** 统计和导出（18 第 6 节）：只有主办方能看，连接数字太小不给准数，表格不执行公式。 */
import { MODULES } from "@jiaoji/activity/registry";
import { ACTIVITY_BLOCKS, blockDefinition } from "@jiaoji/schema";
import { createApp } from "@jiaoji/server";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createReports, type ReportSources, toCsv } from "../src/reports";

const [host, guest, ming] = [randomUUID(), randomUUID(), randomUUID()];
const eventId = randomUUID();
const origin = "http://localhost";

function examples(): ReportSources {
  return {
    signups: {
      standing: async ({ user_id }: { user_id: string }) => ({
        standing:
          user_id === host
            ? { role: "organizer", participant: false, onsite: true }
            : { role: "member", participant: true, onsite: false },
      }),
      roster: async () => ({ members: [] }),
      report: async () => ({
        title: "场",
        members: [
          { id: host, state: "active", organizer: true, duties: [], joined_at: null },
          { id: ming, state: "active", organizer: false, duties: ["judge"], joined_at: null },
          { id: guest, state: "pending", organizer: false, duties: [], joined_at: null },
        ],
      }),
    },
    identity: {
      cards: async () => ({
        cards: [
          { id: ming, displayName: "=1+1", status: "active", handle: null, avatarUpdatedAt: null },
        ],
      }),
    },
    profiles: { publishedUserIds: async () => ({ ids: [ming], public_ids: [] }) },
    contacts: { introductions: async () => ({ sent: 7, accepted: 2 }) },
    rosters: {
      summary: async () => ({ total: 10, claimed: 4 }),
      reconciliation: async () => ({ classes: [], submitted: [] }),
    },
    activities: {
      report: async () => ({
        sections: [{ title: "签到", metrics: [{ label: "已签到", value: "1 / 1" }] }],
        tables: [{ name: "签到", columns: ["姓名"], rows: [["小明"]] }],
      }),
    },
  };
}
function setup(overrides: Partial<ReportSources> = {}) {
  const sources = { ...examples(), ...overrides };
  const { app } = createApp([
    createReports(async (request) => request.headers.get("X-Test-User"), origin, sources).register,
  ]);
  return (userId: string, path = "") =>
    app.request(`${origin}/api/reports/events/${eventId}${path}`, {
      headers: { "X-Test-User": userId },
    });
}

describe("活动统计", () => {
  it("只有主办方能看", async () => {
    expect((await setup()(ming)).status).toBe(403);
    expect((await setup()(ming, "/export?table=报名表")).status).toBe(403);
  });

  it("各服务的总数拼在一起，小数字不给准数", async () => {
    const response = await setup()(host);
    expect(response.status).toBe(200);
    const text = JSON.stringify(await response.json());
    expect(text).not.toContain('"7"');
    for (const part of ["报名", "4 / 10", "1 / 1", "少于 5", "报名表", "签到"]) {
      expect(text).toContain(part);
    }
  });

  it("某个服务连不上时少一栏，别的照常", async () => {
    const call = setup({
      activities: {
        report: async () => {
          throw new Error("down");
        },
      },
    });
    const report = (await (await call(host)).json()) as { tables: string[] };
    expect(report.tables).toEqual(["报名表"]);
  });

  it("导出的表带 BOM，公式开头的内容加引号", async () => {
    const response = await setup()(host, `/export?table=${encodeURIComponent("报名表")}`);
    expect(response.headers.get("Content-Type")).toContain("text/csv");
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain(`"'=1+1","已入场","评委",""`);
    expect((await setup()(host, "/export?table=无")).status).toBe(404);
    expect(toCsv({ name: "t", columns: ['a"b'], rows: [["-1"]] })).toContain(`"a""b"\r\n"'-1"`);
  });
});

describe("各板块自己报数", () => {
  const reporting = Object.values(MODULES).filter((module) => module.report);

  it("原有六种板块、可填写的登记表和声明导出列的板块都报数", () => {
    const expected = new Set(["board", "checkin", "contest", "lottery", "tasks", "team"]);
    for (const block of ACTIVITY_BLOCKS) {
      const writable = block.engine === "records" && block.collection?.cardinality !== "none";
      if (writable || block.columns.length) expected.add(block.kind);
    }
    expect(reporting.map((module) => module.kind).sort()).toEqual([...expected].sort());
  });

  it.each(reporting)("$kind 空板块也报得出，有导出表的列和行对得上", async (module) => {
    const { metrics, table } = await module.report!({
      activityId: randomUUID(),
      open: true,
      admissions: new Map([[ming, randomUUID()]]),
      config: module.defaultConfig(),
      state: module.initialState(),
      actor: { userId: host, role: "organizer", participant: false, onsite: true },
      now: new Date(),
      members: async () => new Map([[ming, "member"]]),
      names: async () => new Map(),
      upstream: {},
    });
    const { engine, columns } = blockDefinition(module.kind);
    expect(metrics.length).toBeGreaterThan(0);
    if (engine === "records") expect(metrics).toContainEqual({ label: "有效提交", value: "0" });
    expect(Boolean(table)).toBe(columns.length > 0);
    if (!table) return;
    // 内置比赛按计分方式选列，登记表则逐列遵循说明。
    const selected =
      engine === "native" ? columns.filter((key) => table.columns.includes(key)) : columns;
    expect(table.columns.length).toBeGreaterThan(0);
    expect(table.columns).toEqual(selected);
    for (const row of table.rows) expect(row).toHaveLength(table.columns.length);
  });
});
