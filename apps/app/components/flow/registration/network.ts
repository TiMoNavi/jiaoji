import { ApiFailure, api } from "@jiaoji/api-client";
import { ContactChannel, InviteCode, type PublicEvent, Uuid } from "@jiaoji/schema";
import { landingFor } from "@jiaoji/web-kit/lib/session";
import { clearDraft, loadDraft, readRetry } from "./draft";
import {
  contactProblem,
  destination,
  initialForm,
  type Contact,
  type Form,
  type Invite,
  type Pending,
  type Recovery,
} from "./steps";

const timeout = (signal?: AbortSignal) => {
  const limit = AbortSignal.timeout(15_000);
  return signal ? AbortSignal.any([signal, limit]) : limit;
};

export async function checkInvite(code: string, signal: AbortSignal): Promise<Invite> {
  if (!code) return { status: "idle" };
  if (!InviteCode.safeParse(code).success)
    return { status: "bad", message: "邀请码是 6 到 8 位字母和数字" };
  try {
    const event = await api<PublicEvent>(
      "/invites/" + encodeURIComponent(code),
      "GET",
      undefined,
      timeout(signal),
    );
    return { status: "ok", title: event.info.title, approval: event.join_policy === "approval" };
  } catch (error) {
    return {
      status: "bad",
      message:
        error instanceof ApiFailure && error.code === "not_found"
          ? "没有找到这个邀请码，看看有没有输错"
          : "查不到活动。请重试，或清空邀请码后继续。",
    };
  }
}

export async function readRegistration(signal: AbortSignal): Promise<Pending | "expired"> {
  try {
    const data = await api<Pending>("/auth/registration", "GET", undefined, timeout(signal));
    if (
      !data?.policy_versions?.privacy ||
      !data.policy_versions.terms ||
      typeof data.return_to !== "string" ||
      (data.draft_id !== undefined && !Uuid.safeParse(data.draft_id).success)
    )
      throw new Error("注册信息不完整，请重新读取");
    return {
      policy_versions: data.policy_versions,
      return_to: landingFor(data.return_to),
      draft_id: data.draft_id,
    };
  } catch (error) {
    if (error instanceof ApiFailure && error.code === "unauthorized") return "expired";
    throw error;
  }
}

async function verifyOwner(owner: string, signal?: AbortSignal) {
  const current = await api<{ id: string }>("/account/me", "GET", undefined, timeout(signal));
  if (!owner || current?.id !== owner)
    throw new ApiFailure("forbidden", "登录账号已变化，请用注册时的账号重新登录");
}

export type RegistrationData = { form: Form; restored: boolean } & (
  { pending: Pending; recovery?: never } | { pending?: never; recovery: Recovery }
);

async function recover(signal: AbortSignal): Promise<RegistrationData | "expired"> {
  const retry = readRetry();
  if (retry) {
    const { owner, target, kind, value } = retry;
    try {
      await verifyOwner(owner, signal);
      return {
        recovery: { owner, target },
        form: { ...initialForm(), step: 1, kind, value },
        restored: true,
      };
    } catch (error) {
      if (!(error instanceof ApiFailure) || !["forbidden", "unauthorized"].includes(error.code))
        throw error;
    }
  }
  if (!signal.aborted) clearDraft();
  return "expired";
}

export async function loadRegistration(signal: AbortSignal): Promise<RegistrationData | "expired"> {
  const pending = await readRegistration(signal);
  if (signal.aborted) return "expired";
  if (pending === "expired") return recover(signal);
  const draft = loadDraft(pending);
  return { pending, form: draft ?? initialForm(), restored: !!draft };
}

export async function createAccount(pending: Pending, form: Form): Promise<Recovery> {
  const target = destination(pending, form.code);
  // 这里只创建账号，报名和名单核验均须返回原活动由本人确认。
  const result = await api<{ id: string }>(
    "/auth/register",
    "POST",
    {
      display_name: form.name.trim(),
      terms_version: pending.policy_versions.terms,
      privacy_version: pending.policy_versions.privacy,
      draft_id: pending.draft_id,
    },
    timeout(),
  );
  const owner = Uuid.safeParse(result?.id).data;
  if (!owner) throw new Error("未收到账号信息，请重新登录后核对联系方式。");
  return { owner, target };
}

async function alreadySaved(owner: string, contact: Contact) {
  await verifyOwner(owner);
  const list = await api<{ items: ContactChannel[] }>("/me/contacts", "GET", undefined, timeout());
  if (!Array.isArray(list?.items)) throw new Error("无法核对已保存的联系方式，请重试。");
  return list.items.some((item) => item.kind === contact.kind && item.value === contact.value);
}

/** 获取确认结果前不能再次注册。重试时核对已保存的渠道，不修改之前的授权。 */
export async function finishContact({ owner }: Recovery, form: Contact, retry: boolean) {
  const problem = contactProblem(form);
  if (problem) throw new Error(problem);
  const contact = { kind: form.kind, value: form.value.trim() };
  if (retry && (await alreadySaved(owner, contact))) return;
  const result = await api(
    "/me/contacts",
    "POST",
    {
      ...contact,
      label: "",
      audience: "connected",
      expected_user_id: owner,
    },
    timeout(),
  );
  const saved = ContactChannel.safeParse(result).data;
  if (
    saved?.kind !== contact.kind ||
    saved.value !== contact.value ||
    saved.audience !== "connected"
  )
    throw new Error("未能确认联系方式是否保存，请重试。");
}
