import { newRequestId } from "@jiaoji/web-kit/lib/utils";
import { api, ApiFailure } from "@jiaoji/api-client";
import { Uuid, type ConfirmedSummary } from "@jiaoji/schema";
import type { PublishedDraft } from "./use-draft";
import { checkOwner, type PreviewAccount } from "./preview-account";
import { draftPath } from "./draft-path";

type PublishInput = {
  eventId?: string;
  accountId: string | undefined;
  draftVersion: number | undefined;
  publicPage: boolean;
  confirmedSummaries?: ConfirmedSummary[];
};
type Publication = {
  public_page: boolean;
  draft_version: number;
  request_id: string;
  selection?: string;
};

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

async function selectionTag(items: ConfirmedSummary[]) {
  const bytes = new TextEncoder().encode(
    JSON.stringify(items.map((s) => [s.fact_id, s.rev, s.text])),
  );
  if (crypto.subtle) {
    const value = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(value)).join(".");
  }
  // 局域网 HTTP 没有 Web Crypto。此值只判断是否先尝试复用编号，服务端仍逐项核对全文。
  return "local-" + bytes.reduce((value, byte) => Math.imul(value ^ byte, 16777619), 2166136261);
}

function operation(key: string, draftVersion: number, publicPage: boolean, selection?: string) {
  const previous = pending(key);
  const same =
    previous?.draft_version === draftVersion &&
    previous.public_page === publicPage &&
    previous.selection === selection;
  const requestId =
    same && Uuid.safeParse(previous.request_id).success ? previous.request_id : newRequestId();
  // 存储值只能提供编号，不能替本人勾选或更改本次提交的范围。
  const body = { public_page: publicPage, draft_version: draftVersion, request_id: requestId };
  remember(key, { ...body, selection });
  return body;
}

export function validVersion(version: number | undefined): version is number {
  return version !== undefined && Number.isSafeInteger(version) && version >= 0;
}

function checkResponse(next: PublishedDraft, owner: string | undefined) {
  if (
    !validVersion(next?.draft_version) ||
    !next.published_no ||
    !Number.isSafeInteger(next.published_no) ||
    next.published_no < 1 ||
    typeof next.public_page !== "boolean"
  )
    throw new Error("未能确认发布结果，请重试");
  checkOwner(owner, next.owner_id);
}

async function submitPublication(
  { accountId, draftVersion, publicPage, eventId, confirmedSummaries = [] }: PublishInput,
  ownerSignal?: AbortSignal,
) {
  if (
    !Uuid.safeParse(accountId).success ||
    !validVersion(draftVersion) ||
    typeof publicPage !== "boolean"
  )
    throw new Error("请等本人草稿加载完成后再发布");
  if (ownerSignal?.aborted) throw new Error("账号或草稿已变化，请重新确认");
  const path = draftPath("publish", eventId);
  const key = `jiaoji-profile-publish:${accountId}` + (eventId ? ":" + eventId : "");
  const items = [...confirmedSummaries].sort((a, b) => a.fact_id.localeCompare(b.fact_id));
  const selection = items.length ? await selectionTag(items) : undefined;
  if (ownerSignal?.aborted) throw new Error("账号或草稿已变化，请重新确认");
  const body = { ...operation(key, draftVersion, publicPage, selection), owner_id: accountId };
  const timeout = AbortSignal.timeout(30000);
  const signal = ownerSignal ? AbortSignal.any([ownerSignal, timeout]) : timeout;
  const clear = () => {
    if (pending(key)?.request_id === body.request_id) remember(key, null);
  };
  try {
    const payload = items.length ? { ...body, confirmed_summaries: items } : body;
    const next = await api<PublishedDraft>(path, "POST", payload, signal);
    if (ownerSignal?.aborted) throw new Error("账号或草稿已变化，请重新确认");
    if (timeout.aborted) throw new Error("请求超时，请稍后重试");
    checkResponse(next, accountId);
    const draft =
      publicPage && next.public_page ? next : { ...next, public_page: false, public_profile: null };
    return { draft, clear };
  } catch (error) {
    if (
      error instanceof ApiFailure &&
      (error.code === "conflict" || error.code === "version_conflict")
    )
      clear();
    throw error;
  }
}

// 服务已发布但最终身份核对被打断时，仍需凭原编号重试，不能提前当成已交付。
export async function publishProfile(
  input: PublishInput,
  signal?: AbortSignal,
  owner?: PreviewAccount,
): Promise<PublishedDraft> {
  if (owner) checkOwner(owner.id, input.accountId);
  let acknowledged = false;
  async function send(current?: AbortSignal) {
    const receipt = await submitPublication(input, current);
    acknowledged = true;
    return receipt;
  }
  try {
    const receipt = owner ? await owner.write(signal ?? owner.signal, send) : await send(signal);
    signal?.throwIfAborted();
    receipt.clear();
    return receipt.draft;
  } catch (error) {
    if (acknowledged && owner && !owner.signal.aborted)
      throw new Error(
        input.publicPage
          ? "已收到发布回执，但核对中断了。如需保持原选择，请重新勾选「本次发布允许未登录访客打开主页」，再点一次发布核对结果。"
          : "已收到发布回执，但核对中断了。请保持原选择，再点一次发布来核对结果。",
      );
    throw error;
  }
}
