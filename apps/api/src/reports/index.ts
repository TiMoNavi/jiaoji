/**
 * 主办方的统计和导出（18 第 6 节）：总数向各服务要，这里只拼装。
 * 某个服务连不上时少那一栏，别的照常给。
 */
import {
  type ACTIVITY_INTERNAL,
  type CONTACT_INTERNAL,
  type SIGNUP_INTERNAL,
  type EventReport,
  type IDENTITY_INTERNAL,
  type InternalApi,
  type PROFILE_INTERNAL,
  type ReportSection,
  type ReportTable,
  type ROSTER_INTERNAL,
} from "@jiaoji/schema";
import { AppError, type ApiModule, httpGuards, uuidParam } from "@jiaoji/server";
import { log } from "@jiaoji/service-kit";
import type { Hono } from "hono";

export interface ReportSources {
  signups: InternalApi<typeof SIGNUP_INTERNAL>;
  identity: InternalApi<typeof IDENTITY_INTERNAL>;
  profiles: InternalApi<typeof PROFILE_INTERNAL>;
  contacts: InternalApi<typeof CONTACT_INTERNAL>;
  activities: InternalApi<typeof ACTIVITY_INTERNAL>;
  rosters: InternalApi<typeof ROSTER_INTERNAL>;
}

/** 少于 5 的“连接”数字不给准数，免得猜出是谁 */
const few = (count: number) => (count > 0 && count < 5 ? "少于 5" : String(count));

/** 公式开头的格子加引号，Excel 打开时不执行 */
const cell = (value: string) =>
  `"${(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;

export const toCsv = (table: ReportTable) =>
  "\uFEFF" + [table.columns, ...table.rows].map((row) => row.map(cell).join(",")).join("\r\n");

const STATES: Record<string, string> = {
  active: "已入场",
  pending: "待审批",
  left: "已退出",
  removed: "已移出",
};
const DUTIES: Record<string, string> = {
  admin: "管理员",
  staff: "工作人员",
  judge: "评委",
  guest: "嘉宾",
};

const optional = <T>(name: string, work: Promise<T>) =>
  work.catch((error: unknown) => {
    log("warn", "统计少了一栏", { source: name, error });
    return null;
  });

async function collectReportData(
  { signups, profiles, contacts, activities, rosters }: ReportSources,
  userId: string,
  eventId: string,
) {
  const { standing } = await signups.standing({ event_id: eventId, user_id: userId });
  if (!standing) throw new AppError("not_found", "活动不存在");
  if (standing.role !== "organizer") {
    throw new AppError("forbidden", "只有主办方能看统计");
  }
  const { members } = await signups.report({ event_id: eventId });
  const people = members.filter((member) => !member.organizer);
  const active = people.filter((member) => member.state === "active");
  const ids = active.map((member) => member.id);
  const [published, introductions, roster, boards] = await Promise.all([
    optional("profile", profiles.publishedUserIds({ ids })),
    optional("contact", contacts.introductions({ event_id: eventId })),
    optional("roster", rosters.summary({ event_id: eventId })),
    optional("activity", activities.report({ event_id: eventId, user_id: userId })),
  ]);
  return { people, active, ids, published, introductions, roster, boards };
}

type ReportData = Awaited<ReturnType<typeof collectReportData>>;

function registrationSection({ active, people, roster }: ReportData): ReportSection {
  return {
    title: "报名",
    metrics: [
      { label: "已入场", value: String(active.length) },
      { label: "待审批", value: String(people.filter((m) => m.state === "pending").length) },
      ...(roster?.total
        ? [{ label: "名单认领", value: `${roster.claimed} / ${roster.total}` }]
        : []),
    ],
  };
}

function reportSections(data: ReportData): ReportSection[] {
  const { published, introductions, boards, ids } = data;
  return [
    registrationSection(data),
    ...(published
      ? [
          {
            title: "画像",
            metrics: [{ label: "已发布画像", value: `${published.ids.length} / ${ids.length}` }],
          },
        ]
      : []),
    ...(boards?.sections ?? []),
    ...(introductions
      ? [
          {
            title: "连接",
            metrics: [
              { label: "发出的介绍", value: few(introductions.sent) },
              { label: "接受的介绍", value: few(introductions.accepted) },
            ],
          },
        ]
      : []),
  ];
}

/** 报名表要名字，只在导出时查 */
async function registrations(
  identity: ReportSources["identity"],
  people: ReportData["people"],
): Promise<ReportTable> {
  const cards = new Map(
    (people.length ? (await identity.cards({ ids: people.map((m) => m.id) })).cards : []).map(
      (card) => [card.id, card.displayName],
    ),
  );
  return {
    name: "报名表",
    columns: ["姓名", "状态", "身份", "入场时间"],
    rows: people.map((member) => [
      cards.get(member.id) ?? "已注销",
      STATES[member.state] ?? member.state,
      member.duties.map((duty) => DUTIES[duty] ?? duty).join("、"),
      member.joined_at ?? "",
    ]),
  };
}

async function build(sources: ReportSources, userId: string, eventId: string) {
  const data = await collectReportData(sources, userId, eventId);
  const { boards, people } = data;
  const report: EventReport = {
    sections: reportSections(data),
    tables: ["报名表", ...(boards?.tables ?? []).map((table) => table.name)],
  };
  return {
    report,
    table: async (name: string) =>
      name === "报名表"
        ? registrations(sources.identity, people)
        : boards?.tables.find((table) => table.name === name),
  };
}

export function createReports(
  authenticate: (request: Request) => Promise<string | null>,
  origin: string,
  { signups, identity, profiles, contacts, activities, rosters }: ReportSources,
) {
  const { signedIn } = httpGuards(authenticate, origin);
  const sources = { signups, identity, profiles, contacts, activities, rosters };

  const register: ApiModule = (api: Hono) => {
    api.get("/reports/events/:id", async (c) => {
      const userId = await signedIn(c);
      c.header("Cache-Control", "no-store");
      return c.json((await build(sources, userId, uuidParam(c, "id"))).report);
    });
    api.get("/reports/events/:id/export", async (c) => {
      const userId = await signedIn(c);
      const built = await build(sources, userId, uuidParam(c, "id"));
      const table = await built.table(c.req.query("table") ?? "");
      if (!table) throw new AppError("not_found", "没有这张表");
      c.header("Cache-Control", "no-store");
      c.header("Content-Type", "text/csv; charset=utf-8");
      c.header(
        "Content-Disposition",
        `attachment; filename*=UTF-8''${encodeURIComponent(`${table.name}.csv`)}`,
      );
      return c.body(toCsv(table));
    });
  };
  return { register };
}
