import { AppError } from "@jiaoji/server";
import type { ActivityRuntime } from "./runtime";
import { viewer } from "./permissions";
import { assertOpened } from "../opening";
import { context, membersOf, moduleOf } from "./states";
import { listRows } from "./store";

async function activeEvent(runtime: ActivityRuntime, eventId: string) {
  const { events } = await runtime.events.gates({ event_ids: [eventId] });
  const event = events.find((item) => item.id.toLowerCase() === eventId.toLowerCase());
  if (!event || event.status !== "published")
    throw new AppError("not_found", "活动尚未发布或已撤下");
  if (event.ends_at && !Number.isFinite(Date.parse(event.ends_at)))
    throw new AppError("conflict", "活动结束时间不正确，请联系主办方");
  return event;
}

/** 上传、完成、下载分别获取本次授权。完成时还会在耗时的内容检查之后再查。 */
export async function attachable(
  runtime: ActivityRuntime,
  userId: string,
  eventId: string,
  id: string,
) {
  const { files, db } = runtime;
  if (!files) throw new AppError("not_found", "这里不能传附件");
  const actor = await viewer(runtime, eventId, userId.toLowerCase());
  const event = await activeEvent(runtime, eventId);
  const members = await membersOf(runtime, eventId);
  if (!members.roles.has(actor.userId)) throw new AppError("not_found", "活动不存在");
  const rows = await listRows(db, eventId);
  const row = rows.find((item) => item.id === id.toLowerCase());
  if (!row || (!row.open && (actor.role !== "organizer" || row.kind === "schedule")))
    throw new AppError("not_found", "没有这个板块");
  const module = moduleOf(row.kind);
  if (!module.attachments) throw new AppError("not_found", "这个板块不能传附件");
  const ctx = await context(runtime, row, { actor, members, rows });
  const slot = (entryId: string, writing = false) =>
    module.attachments!(ctx, entryId.toLowerCase(), members.roles, writing);
  const admissionId = members.admissions.get(actor.userId) ?? null;
  return {
    files,
    row,
    actor,
    slot,
    names: ctx.names,
    admissionId,
    endsAt: event.ends_at,
    clock: runtime.clock,
  };
}

type Access = Awaited<ReturnType<typeof attachable>>;

function deadlines(found: Access, deadline: string | null) {
  const now = found.clock();
  const endsAt = found.endsAt ? Date.parse(found.endsAt) : Infinity;
  const closesAt = deadline ? Date.parse(deadline) : Infinity;
  return {
    now,
    open: now.getTime() < Math.min(endsAt, closesAt),
    first: endsAt < closesAt ? found.endsAt : deadline,
  };
}

export function uploadSlot(found: Access, entryId: string) {
  const slot = found.slot(entryId, true);
  const handout = found.row.kind === "schedule";
  if (!slot)
    throw new AppError(
      "not_found",
      handout ? "该环节未开放资料或授权已撤下，请刷新日程" : "项目已撤下，请刷新看板",
    );
  const { now, open, first } = deadlines(found, slot.deadline);
  if (!open)
    throw new AppError(
      "conflict",
      handout ? "活动已结束，不能再上传讲者资料" : "活动或项目提交已截止，请联系主办方",
    );
  assertOpened({ config: found.row.config, now }, handout ? "讲者资料" : "项目提交");
  if (!found.row.open || !slot.writable)
    throw new AppError(
      "forbidden",
      handout ? "只有主办方能上传讲者资料" : "只有本人或当前队员可上传，请确认项目和组队状态",
    );
  return { team_name: slot.team_name, deadline: first };
}

export function canRemove(found: Access, entryId: string) {
  const slot = found.slot(entryId);
  if (slot?.mayModerate) return true;
  if (!slot?.writable) return false;
  return found.row.open && deadlines(found, slot.deadline).open;
}

export async function attached(
  runtime: ActivityRuntime,
  userId: string,
  eventId: string,
  id: string,
  fileId: string,
) {
  const found = await attachable(runtime, userId, eventId, id);
  const { files } = await found.files.list({ scope: found.row.id });
  const file = files.find((item) => item.id === fileId.toLowerCase());
  if (!file || !found.slot(file.slot)) throw new AppError("not_found", "没有这个附件");
  return { ...found, file };
}
