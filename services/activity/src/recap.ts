import {
  ACTIVITY_BLOCKS,
  ScheduleConfig,
  type ActivityResource,
  type RecapFacts,
  type RecapWindow,
} from "@jiaoji/schema";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { activities } from "./db";
import { countAttendance } from "./attendance";
import { stayingMembers, type SubmissionMembers } from "./modules/board/staying";
import { isUpcoming } from "./opening";
import { configuredRows } from "./presets/status";
import { membersOf } from "./service/states";
import type { ActivitySignups, Snapshot, Transaction } from "./service/types";

function providers(resource: ActivityResource): string[] {
  return ACTIVITY_BLOCKS.filter(
    (block) => block.provides.includes(resource) && block.pages.includes("member"),
  ).map((block) => block.kind);
}

const schedules = providers("sessions");
const boards = providers("entries");
const sources = [...schedules, ...boards, ...providers("teams"), ...providers("attendees")];

/** 取时间、连线核验和写回顾需要的环节名称，不取讲者、地点、资料或收藏记录。 */
function settings(tx: Transaction, event: RecapWindow) {
  const { id, kind, open, config, links } = activities;
  const intervals = sql`(
    select jsonb_agg(jsonb_build_object(
      'id', item->'id', 'title', nullif(trim(item->>'title'), ''),
      'starts_at', item->'starts_at', 'ends_at', item->'ends_at',
      'track', '', 'location', '', 'speaker', '', 'description', ''
    ))
    from jsonb_array_elements(${config}->'items') as item
  )`;
  return tx
    .select({
      id,
      kind,
      open,
      links,
      version: activities.version,
      config: sql<unknown>`case when ${inArray(kind, schedules)}
        then jsonb_build_object('items', coalesce(${intervals}, '[]'::jsonb))
        else ${config} end`,
    })
    .from(activities)
    .where(and(eq(activities.eventId, event.id), inArray(kind, sources)))
    .orderBy(asc(activities.createdAt), asc(id));
}

type Settings = Awaited<ReturnType<typeof settings>>;

function completed(rows: Settings, event: RecapWindow) {
  const first = event.starts_at ? Date.parse(event.starts_at) : -Infinity;
  const last = Date.parse(event.ends_at);
  return rows
    .filter((row) => row.open && schedules.includes(row.kind))
    .flatMap((row) => ScheduleConfig.parse(row.config).items)
    .filter((item) => {
      const start = Date.parse(item.starts_at);
      const end = item.ends_at ? Date.parse(item.ends_at) : start;
      return start >= first && start < last && end <= last;
    })
    .map((item) => item.title);
}

/** 目前作品只在场内展示。只核实仍有本次入场成员的交件数量，不读取作品正文、署名、链接。 */
async function submissions(
  tx: Transaction,
  rows: Settings,
  event: RecapWindow,
  members: Snapshot["members"],
) {
  const end = new Date(event.ends_at);
  const visible = rows.filter(
    (row) => row.open && boards.includes(row.kind) && !isUpcoming(row.config, end),
  );
  if (!visible.length) return 0;
  const results = await tx
    .select({
      authors: sql<SubmissionMembers[]>`(
        select coalesce(jsonb_agg(jsonb_build_object(
          'members', entry->'members', 'admissions', entry->'admissions'
        )), '[]'::jsonb)
        from jsonb_each(${activities.state}->'entries') as contents(id, entry)
      )`,
    })
    .from(activities)
    .where(
      and(
        eq(activities.eventId, event.id),
        inArray(
          activities.id,
          visible.map((row) => row.id),
        ),
      ),
    );
  return results
    .flatMap((row) => row.authors)
    .filter((entry) => stayingMembers(entry, members.roles, members.admissions).length > 0).length;
}

/** 仅由活动服务在锁内核实本场管理者和实际结束时间后调用，不注册为网络接口。 */
export function recapReader(signups: Pick<ActivitySignups, "roster">) {
  return async (tx: Transaction, event: RecapWindow): Promise<RecapFacts> => {
    const members = await membersOf({ signups }, event.id, tx);
    const rows = configuredRows(await settings(tx, event), event, members.admissions);
    const attendance = await countAttendance(tx, event, members, rows);
    const titles = completed(rows, event);
    return {
      sessions: titles.length,
      ...(titles.length
        ? { session_titles: [...new Set(titles)].slice(0, 8).map((text) => text.slice(0, 80)) }
        : {}),
      attendees: attendance.enabled ? attendance.user_ids.length : null,
      projects: await submissions(tx, rows, event, members),
    };
  };
}
