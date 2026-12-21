/**
 * 浏览器里的资料上传：文件直传到对象存储（预签名 POST），再通知服务端开始解析；链接直接提交。
 * 服务端接口见 apps/api/src/materials/index.ts：POST /materials/uploads → 直传 → POST /materials/:id/complete，
 * 之后轮询 GET /materials，直到 ready（可读）或 failed。
 */
import { api, errorText } from "../src/modules/event/api";

export type MaterialStatus = "uploaded" | "scanning" | "parsing" | "ready" | "failed" | "withdrawn";
export type MaterialItem = {
  id: string;
  kind: "file" | "link" | "photo";
  status: MaterialStatus;
  title?: string | null;
  url?: string | null;
  error?: string | null;
};

function materialRequest<T>(path: string, method = "GET", body?: unknown) {
  return api<T>(path, method, body, AbortSignal.timeout(15_000));
}

export const MAX_BYTES = 20 * 1024 * 1024;

const BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  html: "text/html",
  htm: "text/html",
  md: "text/markdown",
  markdown: "text/markdown",
  txt: "text/plain",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};
const PHOTO = ["image/jpeg", "image/png", "image/webp"];

/** 浏览器给的类型有时是空的（.md），按后缀补；不支持的返回 undefined */
export function mimeOf(file: File): string | undefined {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const known = BY_EXTENSION[ext];
  if (known) return known;
  return Object.values(BY_EXTENSION).includes(file.type) ? file.type : undefined;
}

/** 选文件前的检查：返回给人看的原因，没问题返回 undefined */
export function rejectReason(file: File): string | undefined {
  if (!mimeOf(file))
    return "这种文件读不了（支持 PDF、Word、Markdown、文本、网页、PNG/JPG/WebP 图片）";
  if (file.size > MAX_BYTES) return "太大了，超过 20 MB";
  if (file.size === 0) return "文件是空的";
  return undefined;
}

async function sha256Hex(file: File) {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

type Created = { material: MaterialItem; upload: { url: string; fields: Record<string, string> } };

function post(
  upload: Created["upload"],
  file: File,
  mime: string,
  onProgress: (done: number) => void,
) {
  return new Promise<void>((resolve, reject) => {
    const form = new FormData();
    for (const [key, value] of Object.entries(upload.fields)) form.set(key, value);
    form.set("file", new Blob([file], { type: mime }), file.name);
    const request = new XMLHttpRequest();
    request.open("POST", upload.url);
    request.timeout = 120_000;
    request.ontimeout = () => reject(new Error("上传超时，请重新上传"));
    request.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    request.onload = () =>
      request.status >= 200 && request.status < 300
        ? resolve()
        : reject(new Error(`上传没成功（${request.status}）`));
    request.onerror = () => reject(new Error("上传没成功：连不上存储服务"));
    request.send(form);
  });
}

/** 上传一个文件；返回材料 ID。progress 是 0–1 */
export async function uploadFile(file: File, onProgress: (done: number) => void): Promise<string> {
  const mime = mimeOf(file);
  const reason = rejectReason(file);
  if (!mime || reason) throw new Error(reason ?? "这种文件读不了");
  const created = await materialRequest<Created>("/materials/uploads", "POST", {
    kind: PHOTO.includes(mime) ? "photo" : "file",
    title: file.name.slice(0, 255),
    mime,
    size_bytes: file.size,
    sha256: await sha256Hex(file),
  });
  try {
    await post(created.upload, file, mime, onProgress);
  } catch (error) {
    // 仅清理这次直传没完成的占位记录，避免反复重试用完资料名额。
    await materialRequest(`/materials/${created.material.id}`, "DELETE").catch(() => {});
    throw error;
  }
  await materialRequest(`/materials/${created.material.id}/complete`, "POST", {});
  return created.material.id;
}

/** 提交一个链接；返回材料 ID（服务端会拒绝内网地址等，错误信息直接给人看） */
export async function submitLink(url: string): Promise<string> {
  const made = await materialRequest<MaterialItem>("/materials/links", "POST", { url: url.trim() });
  return made.id;
}

export async function listMaterials(): Promise<MaterialItem[]> {
  return (await materialRequest<{ items: MaterialItem[] }>("/materials")).items;
}

/** 等这些材料解析完（ready 或 failed）。每次状态变化回调一次；超时就按当前状态返回 */
export async function waitParsed(
  ids: string[],
  onChange: (items: MaterialItem[]) => void,
  timeoutMs = 120_000,
): Promise<MaterialItem[]> {
  const wanted = new Set(ids);
  if (!wanted.size) return [];
  const t0 = Date.now();
  for (;;) {
    const mine = (await listMaterials()).filter((m) => wanted.has(m.id));
    onChange(mine);
    if (
      (new Set(mine.map((item) => item.id)).size === wanted.size &&
        mine.every((m) => ["ready", "failed", "withdrawn"].includes(m.status))) ||
      Date.now() - t0 >= timeoutMs
    )
      return mine;
    await new Promise((r) => setTimeout(r, 2500));
  }
}

export const STATUS_TEXT: Record<MaterialStatus, string> = {
  uploaded: "已收到，排队中",
  scanning: "检查文件",
  parsing: "正在读",
  ready: "已读完",
  failed: "没读成",
  withdrawn: "已撤回",
};

export function materialProblem(item?: MaterialItem) {
  if (!item) return "查不到这份资料，请检查后重试";
  if (item.status === "ready") return;
  if (item.status === "failed") return item.error || "解析失败，请重新上传或粘贴正文";
  if (item.status === "withdrawn") return STATUS_TEXT.withdrawn;
  return "等待解析超时，稍后可在对话里请 AI 重新查看";
}

type Submission = { name: string; file?: File };

/** 引导和聊天共用。按提交时拿到的 ID 核对每一项，不能拿同名的旧文件代替。 */
export async function prepareMaterials(
  submissions: Submission[],
  onProgress: (message: string) => void,
) {
  const ready: Submission[] = [];
  const problems: string[] = [];
  if (!submissions.length) return { ready, problems };
  onProgress(`正在提交 ${submissions.length} 项资料…`);
  const results = await Promise.allSettled(
    submissions.map(({ name, file }) => (file ? uploadFile(file, () => {}) : submitLink(name))),
  );
  const pending = new Map<string, Submission>();
  results.forEach((result, index) => {
    const entry = submissions[index];
    if (result.status === "fulfilled") pending.set(result.value, entry);
    else problems.push(`${entry.name}（${errorText(result.reason)}）`);
  });
  if (!pending.size) return { ready, problems };
  let latest: MaterialItem[] = [];
  let pollError: string | undefined;
  try {
    await waitParsed([...pending.keys()], (items) => {
      latest = items;
      const count = items.filter((m) => m.status === "ready").length;
      onProgress(`正在读取资料，已读完 ${count}/${pending.size} 项…`);
    });
  } catch (error) {
    pollError = errorText(error);
  }
  for (const [id, entry] of pending) {
    const item = latest.find((m) => m.id === id);
    const reason = materialProblem(item);
    if (!reason) ready.push(entry);
    else
      problems.push(
        `${entry.name}（${item?.status === "failed" ? reason : (pollError ?? reason)}）`,
      );
  }
  return { ready, problems };
}
