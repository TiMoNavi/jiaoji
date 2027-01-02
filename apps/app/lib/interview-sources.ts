import { api } from "@jiaoji/api-client";
import { draftPath } from "@jiaoji/feature-profile/use-draft";
import type { ProfileFirstStep } from "@jiaoji/schema";

type Item = ProfileFirstStep["materials"][number];
export type InterviewFile = { id: string; kind: Item["kind"] | "photo"; name: string };
export type MaterialSelection = Awaited<ReturnType<typeof readSelection>>;

function readable(page: ProfileFirstStep) {
  if (
    page.materials_unavailable ||
    !Number.isSafeInteger(page.draft_version) ||
    page.draft_version < 0
  )
    throw new Error("暂时无法核对访谈资料，请重新读取。");
  return page.materials.filter(
    (row) => row.status === "ready" && (row.kind === "file" || row.kind === "link"),
  );
}

function labelFor(item: Item, fallback?: string) {
  const title = item.title?.trim() || fallback?.trim();
  if (item.kind === "file") return title || "未命名文件";
  if (!title) return "已提交的链接";
  try {
    return new URL(title).hostname || "已提交的链接";
  } catch {
    return title.split(/[?#]/)[0] || "已提交的链接";
  }
}

export async function readSelection(attached: InterviewFile[], eventId?: string) {
  const page = await api<ProfileFirstStep>(
    draftPath("first-step", eventId),
    "GET",
    undefined,
    AbortSignal.timeout(12_000),
  );
  return selectionOf(page, attached);
}

export function selectionOf(page: ProfileFirstStep, attached: InterviewFile[]) {
  const materials = readable(page);
  const previous = page.material_ids ?? [];
  const uploads = attached.filter(({ kind }) => kind !== "photo");
  for (const { id, kind } of uploads) {
    if (!materials.some((item) => item.id === id && item.kind === kind))
      throw new Error("本次上传的资料已撤回或暂不可用，请重新读取或取消。");
  }
  const rows = materials
    .map((item) => {
      const added = uploads.find(({ id }) => id === item.id);
      return {
        id: item.id,
        kind: item.kind,
        attached: !!added,
        label: labelFor(item, added?.name),
      };
    })
    .sort((a, b) => Number(b.attached) - Number(a.attached));
  const active = previous.filter((id) => rows.some((row) => row.id === id));
  const ids = Array.from(new Set([...active, ...uploads.map((item) => item.id)]));
  return { version: page.draft_version, ids, rows, unavailable: previous.length - active.length };
}

export async function saveSelection(view: MaterialSelection, ids: string[], eventId?: string) {
  const chosen = new Set(ids);
  if (chosen.size > 12 || chosen.size !== ids.length)
    throw new Error("请最多选择 12 份不同的资料。");
  if (ids.some((id) => !view.rows.some((item) => item.id === id)))
    throw new Error("选择的资料发生变化，请重新读取。");
  const saved = await api<ProfileFirstStep>(
    draftPath("first-step", eventId),
    "PUT",
    { draft_version: view.version, material_ids: ids },
    AbortSignal.timeout(15_000),
  );
  const ready = new Set(readable(saved).map((item) => item.id));
  const confirmed = new Set(saved.material_ids);
  if (
    saved.draft_version < view.version ||
    saved.material_ids?.length !== chosen.size ||
    confirmed.size !== chosen.size ||
    ids.some((id) => !confirmed.has(id) || !ready.has(id))
  )
    throw new Error("资料选择有变化，请重新读取并核对。");
  return saved;
}

// 只告诉助手看哪一类资料。文件名和完整链接不进入聊天记录，正文由工具按当下授权读取。
export function interviewMessage(text: string, count: number, photos: number) {
  return [
    count > 0 ? `我选了 ${count} 份访谈资料，请根据我所选的内容提问。` : "",
    photos > 0 ? `我上传了 ${photos} 张照片，请先让我确认怎么使用。` : "",
    text.trim(),
  ]
    .filter(Boolean)
    .join(" ");
}
