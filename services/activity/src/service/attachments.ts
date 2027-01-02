import type { EntryFileList, StartFileUpload, StoredFile } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { rejectContacts } from "../text";
import { attachable, attached, canRemove, uploadSlot } from "./file-access";
import { download } from "./download";
import type { ActivityRuntime } from "./runtime";
import type { ActivityFiles } from "./types";

export async function fileList(
  runtime: ActivityRuntime,
  userId: string,
  eventId: string,
  id: string,
): Promise<EntryFileList> {
  const found = await attachable(runtime, userId, eventId, id);
  const all = (await found.files.list({ scope: found.row.id })).files;
  const shown = all.filter((file) => found.slot(file.slot));
  if (!shown.length) return { files: [] };
  const names = await found.names([...new Set(shown.map((file) => file.uploader_id))]);
  // 读取文件和昵称期间，主办方可能已收回授权或更换讲者。
  const current =
    found.row.kind === "schedule" ? await attachable(runtime, userId, eventId, id) : found;
  const visible = current === found ? shown : shown.filter((file) => current.slot(file.slot));
  return {
    files: visible.map((file) => ({
      id: file.id,
      entry_id: file.slot,
      name: file.name,
      size: file.size,
      uploader_name: names.get(file.uploader_id) ?? "已注销",
      // 普通改名不改上传快照。若板块已收起队名，旧版本也不能再展示它。
      team_name: current.slot(file.slot)?.team_name ? file.team_name : null,
      created_at: file.created_at,
      superseded: file.superseded,
      removable: canRemove(current, file.slot),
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
  const { team_name, deadline } = uploadSlot(found, entryId);
  rejectContacts(input.name);
  return found.files.reserve({
    scope: found.row.id,
    slot: entryId.toLowerCase(),
    event_id: found.row.eventId,
    uploader_id: found.actor.userId,
    admission_id: found.admissionId,
    deadline,
    team_name,
    name: input.name,
    size: input.size,
  });
}

function verifyUploader(
  found: Awaited<ReturnType<typeof attachable>>,
  upload: { file: StoredFile; admission_id: string | null },
) {
  const slot = uploadSlot(found, upload.file.slot);
  if (
    upload.file.uploader_id !== found.actor.userId ||
    (upload.admission_id !== null && upload.admission_id !== found.admissionId)
  )
    throw new AppError("forbidden", "上传者或入场身份已变化，请重新选择文件上传");
  return slot;
}

type UploadRequest = Parameters<ActivityFiles["upload"]>[0];

async function authorized(runtime: ActivityRuntime, eventId: string, request: UploadRequest) {
  const { scope, uploader_id } = request;
  try {
    const found = await attachable(runtime, uploader_id, eventId, scope);
    const upload = await found.files.upload(request);
    const { deadline } = verifyUploader(found, upload);
    return { files: found.files, ready: upload.ready, deadline };
  } catch (error) {
    if (error instanceof AppError && ["forbidden", "not_found", "conflict"].includes(error.code)) {
      // 明确撤权或截止时立即清掉私有副本。服务暂不可用则保留，允许重试。
      try {
        await runtime.files?.cancel({ ...request, event_id: eventId });
      } catch {
        throw new AppError("unavailable", "暂时无法清理本次上传，请稍后刷新后重试");
      }
    }
    throw error;
  }
}

export async function fileComplete(
  runtime: ActivityRuntime,
  userId: string,
  eventId: string,
  id: string,
  fileId: string,
) {
  const request = {
    scope: id.toLowerCase(),
    id: fileId.toLowerCase(),
    uploader_id: userId.toLowerCase(),
  };
  const before = await authorized(runtime, eventId, request);
  if (before.ready) return;
  await before.files.inspect(request);
  const { files, ready, deadline } = await authorized(runtime, eventId, request);
  if (!ready) await files.complete({ ...request, inspected: true, deadline });
}

export async function fileLink(
  runtime: ActivityRuntime,
  userId: string,
  eventId: string,
  id: string,
  fileId: string,
) {
  const { row, file } = await attached(runtime, userId, eventId, id, fileId);
  return { url: `/api/events/${row.eventId}/activities/${row.id}/files/${file.id}/download` };
}

export async function fileDownload(
  runtime: ActivityRuntime,
  userId: string,
  eventId: string,
  id: string,
  fileId: string,
  signal: AbortSignal,
) {
  const { files, row, file } = await attached(runtime, userId, eventId, id, fileId);
  const { url } = await files.link({ scope: row.id, id: file.id });
  if (row.kind !== "schedule") return download(url, file, signal);
  // 取回对象存储的响应头后再复验。若已撤下，先中止私有下载，不把响应流传给浏览器。
  const stop = new AbortController();
  const response = await download(url, file, AbortSignal.any([signal, stop.signal]));
  try {
    await attached(runtime, userId, eventId, id, fileId);
    return response;
  } catch (error) {
    stop.abort();
    throw error;
  }
}

export async function fileRemove(
  runtime: ActivityRuntime,
  userId: string,
  eventId: string,
  id: string,
  fileId: string,
) {
  const found = await attached(runtime, userId, eventId, id, fileId);
  if (!canRemove(found, found.file.slot))
    throw new AppError(
      "forbidden",
      found.row.kind === "schedule" ? "只有主办方能撤下讲者资料" : "只能在截止前撤下自己的附件",
    );
  await found.files.remove({ scope: found.row.id, id: found.file.id });
}
