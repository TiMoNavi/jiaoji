import { checkContactValue, DisplayNameInput, type ContactKind } from "@jiaoji/schema";
import { landingFor } from "@jiaoji/web-kit/lib/session";

export type Pending = {
  policy_versions: { terms: string; privacy: string; match: string };
  return_to: string;
  draft_id?: string;
};
export type Recovery = { owner: string; target: string };
export type Contact = { kind: ContactKind; value: string };
export type Form = Contact & { name: string; code: string; step: 0 | 1 | 2 };
export type Agreement = { terms: boolean; privacy: boolean };
export type Invite =
  | { status: "idle" | "checking" }
  | { status: "ok"; title: string; approval: boolean }
  | { status: "bad"; message: string };

export function initialForm(): Form {
  return { name: "", kind: "wechat_id", value: "", code: "", step: 0 };
}

export const channels = {
  wechat_id: { name: "微信", placeholder: "填写微信号", mode: "text", complete: "off" },
  phone: { name: "手机号", placeholder: "填写手机号", mode: "tel", complete: "tel" },
  email: { name: "邮箱", placeholder: "填写邮箱", mode: "email", complete: "email" },
} as const;

export function chooseChannel(form: Form, kind: ContactKind): Form {
  return form.kind === kind ? form : { ...form, kind, value: "" };
}

export function contactProblem({ kind, value }: Contact) {
  const text = value.trim();
  if (!text) return "请至少留一种联系方式";
  if (text.length > 80) return "联系方式不能超过 80 个字";
  return checkContactValue(kind, text);
}

export function canContinue(form: Form, agreed: Agreement) {
  if (!DisplayNameInput.safeParse({ display_name: form.name }).success) return false;
  if (form.step === 0) return true;
  if (contactProblem(form)) return false;
  return form.step === 1 || (agreed.terms && agreed.privacy);
}

export function destination(pending: Pending, code: string) {
  const target = landingFor(pending.return_to);
  return target === "/events" ? landingFor(target, code) : target;
}

export function normalizeCode(code: string) {
  return code
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "")
    .slice(0, 8);
}
