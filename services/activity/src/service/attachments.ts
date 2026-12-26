import type { ActivityRuntime } from "./runtime";
import { AppError } from "@jiaoji/server";
import { assertRunning, viewer } from "./permissions";
import { context, membersOf, moduleOf } from "./states";
import { find, listRows } from "./store";
import type { EntryFileList, EventRole, StartFileUpload } from "@jiaoji/schema";
import { rejectContacts } from "../text";

/** 附件挂在某个板块的某一项上：先确认身份，再问板块这一项能不能挂 */
async function attachable(runtime: ActivityRuntime, userId: string, eventId: string, id: string) {
  const { files, db } = runtime;

  if (!files) throw new AppError("not_found", "这里不能传附件");
  const actor = await viewer(runtime, eventId, userId);
  const members = await membersOf(runtime, eventId);
  const { row, rows } = await db.transaction(async (tx) => ({
    row: await find(tx, eventId, id),
    rows: await listRows(tx, eventId),
  }));
  const module = moduleOf(row.kind);
  if (!module.attachments) throw new AppError("not_found", "这个板块不能传附件");
  const ctx = await context(runtime, row, { actor, members, rows });
  const slot = (entryId: string) => module.attachments!(ctx, entryId);
  return { files, row, actor, slot, names: ctx.names };
}

function writableSlot(
  slot: ReturnType<Awaited<ReturnType<typeof attachable>>["slot"]>,
  open: boolean,
  role: EventRole,
) {
  if (!slot) throw new AppError("not_found", "没有这一项");
  if (!slot.writable || (!open && role !== "organizer")) {
    throw new AppError("forbidden", "现在不能改这一项的附件");
  }
  return slot;
}

/** 这个附件在本板块里、挂着的项还在 */
async function attached(
  runtime: ActivityRuntime,
  userId: string,
  eventId: string,
  id: string,
  fileId: string,
) {
  const found = await attachable(runtime, userId, eventId, id);
  const file = (await found.files.list({ scope: id })).files.find((one) => one.id === fileId);
  if (!file || !found.slot(file.slot)) throw new AppError("not_found", "没有这个附件");
  return { ...found, file };
}

export async function fileList(
  runtime: ActivityRuntime,
  userId: string,
  eventId: string,
  id: string,
): Promise<EntryFileList> {
  const found = await attachable(runtime, userId, eventId, id);
  const all = (await found.files.list({ scope: id })).files;
  const shown = all.filter((file) => found.slot(file.slot));
  const names = await found.names([...new Set(shown.map((file) => file.uploader_id))]);
  return {
    files: shown.map((file) => ({
      id: file.id,
      entry_id: file.slot,
      name: file.name,
      size: file.size,
      uploader_name: names.get(file.uploader_id) ?? "已注销",
      team_name: file.team_name,
      created_at: file.created_at,
      superseded: file.superseded,
      removable:
        Boolean(found.slot(file.slot)?.writable) &&
        (found.row.open || found.actor.role === "organizer"),
    })),
  };
}

export async function fileStart(
  runtime: ActivityRuntime,
  userId: string,
  eventId: string,
  id: string,
  entryId: string,
  input: StartFileUpload,
) {
  const found = await attachable(runtime, userId, eventId, id);
  await assertRunning(runtime, eventId, found.actor);
  const slot = writableSlot(found.slot(entryId), found.row.open, found.actor.role);
  rejectContacts(input.name);
  return found.files.reserve({
    scope: id,
    slot: entryId,
    event_id: eventId,
    uploader_id: userId,
    team_name: slot.team_name,
    ...input,
  });
}

export async function fileComplete(
  runtime: ActivityRuntime,
  userId: string,
  eventId: string,
  id: string,
  fileId: string,
) {
  const found = await attachable(runtime, userId, eventId, id);
  await found.files.complete({ scope: id, id: fileId, uploader_id: userId });
}

export async function fileLink(
  runtime: ActivityRuntime,
  userId: string,
  eventId: string,
  id: string,
  fileId: string,
) {
  const found = await attached(runtime, userId, eventId, id, fileId);
  return found.files.link({ scope: id, id: fileId });
}

export async function fileRemove(
  runtime: ActivityRuntime,
  userId: string,
  eventId: string,
  id: string,
  fileId: string,
) {
  const found = await attached(runtime, userId, eventId, id, fileId);
  await assertRunning(runtime, eventId, found.actor);
  writableSlot(found.slot(found.file.slot), found.row.open, found.actor.role);
  await found.files.remove({ scope: id, id: fileId });
}
