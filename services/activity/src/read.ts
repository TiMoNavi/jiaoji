/**
 * 活动功能模块给别的服务的读接口（经 ACTIVITY_INTERNAL）。推荐用它限定范围、补充依据。
 * 不按访问者裁剪：只给本场成员在“现场”页都看得到的内容，签到只用来筛选，不返回时间。
 */
import type { Db } from "@jiaoji/db";
import type { Snapshot } from "./service/types";
import { membersOf } from "./service/states";
import { and, eq, inArray } from "drizzle-orm";
import { activities } from "./db";
import type { ActivitySignups } from "./service";
import type { Resources } from "./framework";
import { MODULES } from "./registry";
import { active, type State } from "./team/state";
import { isUpcoming } from "./opening";

async function sources(
  db: Pick<Db, "select">,
  eventId: string,
  name: "attendees" | "entries",
  now: Date,
) {
  const kinds = Object.values(MODULES).filter((module) => module.provide?.[name]);
  const rows = await db
    .select()
    .from(activities)
    .where(
      and(
        eq(activities.eventId, eventId),
        eq(activities.open, true),
        inArray(
          activities.kind,
          kinds.map((module) => module.kind),
        ),
      ),
    );
  return rows.filter((row) => !isUpcoming(row.config, now));
}

/** 至少一块已开放但无人签到为 []，所有签到尚未开放为 null。 */
async function collect<Name extends "attendees" | "entries">(
  db: Pick<Db, "select">,
  eventId: string,
  name: Name,
  members: Snapshot["members"],
  now: Date,
): Promise<Resources[Name] | null> {
  const rows = await sources(db, eventId, name, now);
  if (!rows.length) return null;
  const given = await Promise.all(
    rows.map((row) =>
      MODULES[row.kind as keyof typeof MODULES].provide![name]!({
        activityId: row.id,
        open: row.open,
        admissions: members.admissions,
        config: row.config as never,
        state: row.state as never,
        actor: { userId: "", role: "member", participant: false, onsite: false },
        now,
        members: async () => members.roles,
        names: async () => new Map(),
        upstream: {},
      }),
    ),
  );
  return given.flat() as Resources[Name];
}

/** 撤下的招募不再对外提供，原队员退出前仍然有队伍。 */
async function unassigned(db: Pick<Db, "select">, eventId: string, members: Snapshot["members"]) {
  const rows = await db
    .select({ state: activities.state })
    .from(activities)
    .where(
      and(eq(activities.eventId, eventId), eq(activities.kind, "team"), eq(activities.open, true)),
    );
  if (!rows.length) return null;
  const taken = new Set<string>();
  for (const row of rows) {
    const { teams } = active(row.state as State, members.roles, members.admissions);
    for (const team of Object.values(teams)) {
      for (const id of team.members) taken.add(id);
    }
  }
  return [...members.roles.keys()].filter((id) => !taken.has(id));
}

export function createActivityReader(
  db: Pick<Db, "select">,
  signups: Pick<ActivitySignups, "roster">,
  clock: () => Date = () => new Date(),
) {
  return {
    /** 已签到的人，或还没有队伍的人；活动没开对应的板块时返回 null */
    async pool(eventId: string, scope: "checked_in" | "no_team"): Promise<string[] | null> {
      const members = await membersOf({ signups }, eventId);
      if (scope === "checked_in") {
        const present = await collect(db, eventId, "attendees", members, clock());
        return present && [...new Set(present)].filter((id) => members.roles.has(id));
      }
      return unassigned(db, eventId, members);
    },

    /** 本场项目看板上的项目 */
    async projects(eventId: string) {
      const members = await membersOf({ signups }, eventId);
      const projects = await collect(db, eventId, "entries", members, clock());
      // 看板留有提交时的队员快照。已离场者不能继续成为推荐依据。
      return (projects ?? []).map((entry) => ({
        ...entry,
        members: entry.members.filter((id) => members.roles.has(id)),
      }));
    },
  };
}
