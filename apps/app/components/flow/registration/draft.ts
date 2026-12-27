import { ContactKind, Uuid } from "@jiaoji/schema";
import { landingFor } from "@jiaoji/web-kit/lib/session";
import { normalizeCode, type Contact, type Form, type Pending, type Recovery } from "./steps";

const key = "jiaoji:signup:1";
const lifetime = 10 * 60 * 1000;

export function clearDraft() {
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // 浏览器禁用暂存时，仍可在这一页完成注册。
  }
}

function store(data: object, now: number) {
  try {
    window.sessionStorage.setItem(key, JSON.stringify({ ...data, saved: now }));
  } catch {
    clearDraft();
  }
}

function read(now: number) {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const data = JSON.parse(raw);
    const elapsed = now - data?.saved;
    if (Number.isFinite(data?.saved) && elapsed >= 0 && elapsed < lifetime)
      return data as Record<string, unknown>;
  } catch {
    // 读取失败时丢弃旧数据，绝不尝试交给另一次注册。
  }
  clearDraft();
  return null;
}

function contact(data: Record<string, unknown>): Contact | null {
  const kind = ContactKind.safeParse(data.kind).data;
  if (!kind || typeof data.value !== "string" || data.value.length > 80) return null;
  return { kind, value: data.value };
}

/** 草稿仅在当前标签页、本次待注册流程有效。协议必须由本人重新确认。 */
export function saveDraft(pending: Pending, form: Form, now = Date.now()) {
  if (!pending.draft_id) return clearDraft();
  const { name, kind, value, code, step } = form;
  store({ draft: pending.draft_id, name, kind, value, code, step }, now);
}

export function loadDraft(pending: Pending, now = Date.now()): Form | null {
  const data = read(now);
  if (!data) return null;
  const { name, code, step } = data;
  const channel = contact(data);
  if (
    pending.draft_id &&
    pending.draft_id === data.draft &&
    channel &&
    typeof name === "string" &&
    name.length <= 16 &&
    typeof code === "string" &&
    (step === 0 || step === 1 || step === 2)
  ) {
    return {
      name,
      code: pending.return_to === "/events" ? normalizeCode(code) : "",
      step,
      ...channel,
    };
  }
  clearDraft();
  return null;
}

function recoveryPath(target: string) {
  const path = landingFor(target);
  if (path.startsWith("/checkin")) return "/events";
  return path.split("?roster=")[0]!;
}

export function saveRetry({ owner, target }: Recovery, { kind, value }: Contact, now = Date.now()) {
  store({ owner, target: recoveryPath(target), kind, value }, now);
}

/** 仅供登录核对，必须先验证当前会话仍是该账号，再将值放回表单。 */
export function readRetry(now = Date.now()): (Recovery & Contact) | null {
  const data = read(now);
  if (!data) return null;
  const owner = Uuid.safeParse(data.owner).data;
  const channel = contact(data);
  if (!owner || !channel || typeof data.target !== "string") return null;
  return { owner, target: recoveryPath(data.target), ...channel };
}
