import { api, ApiFailure } from "@jiaoji/api-client";
import { Uuid } from "@jiaoji/schema";
import type { PublishedDraft } from "./use-draft";

type PublishInput = {
  accountId: string | undefined;
  draftVersion: number | undefined;
  publicPage: boolean;
};
type Publication = { public_page: boolean; draft_version: number; request_id: string };

// 局域网 HTTP 下没有 crypto.randomUUID。
function newRequestId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

// 只记未确认操作，不保留画像内容。存储受限时，当前页面内仍可重试。
const fallback = new Map<string, Publication | null>();

function pending(key: string): Publication | null {
  if (fallback.has(key)) return fallback.get(key) ?? null;
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

function remember(key: string, body: Publication | null) {
  try {
    if (body) sessionStorage.setItem(key, JSON.stringify(body));
    else sessionStorage.removeItem(key);
    fallback.delete(key);
  } catch {
    fallback.set(key, body);
  }
}

function operation(key: string, draftVersion: number, publicPage: boolean): Publication {
  const previous = pending(key);
  const same = previous?.draft_version === draftVersion && previous.public_page === publicPage;
  const requestId =
    same && Uuid.safeParse(previous.request_id).success ? previous.request_id : newRequestId();
  // 存储值只能提供编号，不能替本人勾选或更改本次提交的范围。
  const body = { public_page: publicPage, draft_version: draftVersion, request_id: requestId };
  remember(key, body);
  return body;
}

export function validVersion(version: number | undefined): version is number {
  return version !== undefined && Number.isSafeInteger(version) && version >= 0;
}

function checkResponse(next: PublishedDraft) {
  if (
    !validVersion(next?.draft_version) ||
    !next.published_no ||
    !Number.isSafeInteger(next.published_no) ||
    next.published_no < 1 ||
    typeof next.public_page !== "boolean"
  )
    throw new Error("未能确认发布结果，请重试");
}

export async function publishProfile(
  { accountId, draftVersion, publicPage }: PublishInput,
  ownerSignal?: AbortSignal,
): Promise<PublishedDraft> {
  if (
    !Uuid.safeParse(accountId).success ||
    !validVersion(draftVersion) ||
    typeof publicPage !== "boolean"
  )
    throw new Error("请等本人草稿加载完成后再发布");
  if (ownerSignal?.aborted) throw new Error("账号或草稿已变化，请重新确认");
  const key = `jiaoji-profile-publish:${accountId}`;
  const body = operation(key, draftVersion, publicPage);
  const timeout = AbortSignal.timeout(30000);
  const signal = ownerSignal ? AbortSignal.any([ownerSignal, timeout]) : timeout;
  const clear = () => {
    if (pending(key)?.request_id === body.request_id) remember(key, null);
  };
  try {
    const next = await api<PublishedDraft>("/me/profile/publish", "POST", body, signal);
    if (ownerSignal?.aborted) throw new Error("账号或草稿已变化，请重新确认");
    if (timeout.aborted) throw new Error("请求超时，请稍后重试");
    checkResponse(next);
    clear();
    if (publicPage && next.public_page === true) return next;
    return { ...next, public_page: false, public_profile: null };
  } catch (error) {
    if (
      error instanceof ApiFailure &&
      (error.code === "conflict" || error.code === "version_conflict")
    )
      clear();
    throw error;
  }
}
