/**
 * 活动功能模块给别的服务的读接口（经 EVENT_INTERNAL）。推荐用它限定范围、补充依据。
 * 不按访问者裁剪：只给本场成员在“现场”页都看得到的内容，签到只用来筛选，不返回时间。
 */
import type { Db } from "@jiaoji/db";
import type { EventRole } from "@jiaoji/schema";
import { and, eq, inArray } from "drizzle-orm";
import { activities, eventMembers } from "../db";
import type { Resources } from "./framework";
import { MODULES } from "./registry";

export function createActivityReader(db: Pick<Db, "select">) {
  /** 本场某几类板块提供的内容；没开这类板块时返回 null */
  async function collect<Name extends "attendees" | "teams" | "entries">(
    eventId: string,
    name: Name,
    members: Map<string, EventRole>,
  ): Promise<Resources[Name] | null> {
    const kinds = Object.values(MODULES).filter((module) => module.provide?.[name]);
    const rows = await db
      .select()
      .from(activities)
      .where(
        and(
          eq(activities.eventId, eventId),
          inArray(
            activities.kind,
            kinds.map((module) => module.kind),
          ),
        ),
      );
    if (!rows.length) return null;
    const given = await Promise.all(
      rows.map((row) =>
        MODULES[row.kind as keyof typeof MODULES].provide![name]!({
          activityId: row.id,
          config: row.config as never,
          state: row.state as never,
          actor: { userId: "", role: "member", participant: false, onsite: false },
          now: new Date(),
          members: async () => members,
          names: async () => new Map(),
          upstream: {},
        }),
      ),
    );
    return given.flat() as Resources[Name];
  }

  async function membersOf(eventId: string) {
    const rows = await db
      .select({ userId: eventMembers.userId, role: eventMembers.role })
      .from(eventMembers)
      .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.state, "active")));
    return new Map(rows.map((row) => [row.userId, row.role as EventRole]));
  }

  return {
    /** 已签到的人，或还没有队伍的人；活动没开对应的板块时返回 null */
    async pool(eventId: string, scope: "checked_in" | "no_team"): Promise<string[] | null> {
      const members = await membersOf(eventId);
      if (scope === "checked_in") {
        const present = await collect(eventId, "attendees", members);
        return present && [...new Set(present)].filter((id) => members.has(id));
      }
      const teams = await collect(eventId, "teams", members);
      if (!teams) return null;
      const taken = new Set(teams.flatMap((team) => team.members));
      return [...members.keys()].filter((id) => !taken.has(id));
    },

    /** 本场项目看板上的项目 */
    async projects(eventId: string) {
      return (await collect(eventId, "entries", await membersOf(eventId))) ?? [];
    },
  };
}
