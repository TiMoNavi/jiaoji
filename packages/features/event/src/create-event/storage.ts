import { EventTemplateId, JoinPolicy, Uuid } from "@jiaoji/schema";
import { newRequestId } from "@jiaoji/web-kit/lib/utils";
import { blank, entryLabels, questionChoices, type Form } from "./model";

const keyFor = (owner: string) => "jiaoji:create-event:v1:" + owner;
const unavailable = "浏览器不能暂存草稿，请留在本页完成发布。";
const conflict = "另一页改过这份草稿，请刷新后再继续。";

function valid(form: Form) {
  if (!form || !Uuid.safeParse(form.request).success || ![1, 2, 3].includes(form.step))
    return false;
  if (form.template !== null && !EventTemplateId.safeParse(form.template).success) return false;
  if (form.join !== null && !JoinPolicy.safeParse(form.join).success) return false;
  if (form.step > 1 && !(form.template && form.join)) return false;
  if (
    !["blank", "fixed", "pending", "manual"].includes(form.mode) ||
    !Object.hasOwn(entryLabels, form.entry)
  )
    return false;
  if (![form.wait, form.assisted].every((flag) => typeof flag === "boolean")) return false;
  if (
    !Array.isArray(form.questions) ||
    !form.questions.every((id) => questionChoices.some((q) => q.id === id))
  )
    return false;
  const fields = [
    form.title,
    form.location,
    form.description,
    form.capacity,
    form.idea,
    form.date,
    form.through,
    form.from,
    form.until,
  ];
  return (
    fields.every((value) => typeof value === "string") &&
    form.title.length <= 40 &&
    form.location.length <= 80 &&
    form.description.length <= 2000 &&
    form.capacity.length <= 16 &&
    form.idea.length <= 500 &&
    [form.date, form.through].every((value) => !value || /^\d{4}-\d{2}-\d{2}$/.test(value)) &&
    [form.from, form.until].every((value) => !value || /^\d{2}:\d{2}$/.test(value))
  );
}

function readRoster(key: string, token: string) {
  try {
    const data = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (data?.token === token && typeof data.roster === "string")
      return { roster: data.roster, informed: data.informed === true };
  } catch {
    // 关闭标签页或禁用会话存储后，不能凭旧的告知记录放行。
  }
  return { roster: "", informed: false };
}

export function openDraft(owner: string) {
  const key = keyFor(owner);
  const empty = blank();
  let raw: string | null = null;
  let writable = true;
  try {
    raw = localStorage.getItem(key);
  } catch {
    writable = false;
  }
  let initial = empty;
  let warning = writable ? "" : unavailable;
  if (raw) {
    try {
      const saved = JSON.parse(raw);
      if (saved?.owner !== owner || !valid(saved.form)) throw new Error();
      const list = saved.token && readRoster(key, saved.token);
      initial = { ...saved.form, roster: list?.roster ?? "", informed: list?.informed ?? false };
      warning = saved.token && !list?.roster ? "名单只在原标签页暂存，请重新粘贴并确认。" : "";
    } catch {
      warning = "这份本机草稿读不出来。可以重新填写，之前建好的草稿还在“我的活动”。";
    }
  }
  return { initial, restored: initial !== empty, warning, ...writer(owner, key, raw, writable) };
}

function writer(owner: string, key: string, before: string | null, enabled: boolean) {
  let raw = before;
  function current() {
    if (!enabled) return true;
    try {
      return localStorage.getItem(key) === raw;
    } catch {
      return false;
    }
  }
  function assertCurrent() {
    if (!current()) throw new Error(conflict);
  }
  function save(form: Form | null): string {
    if (!enabled) return unavailable;
    if (!current()) return conflict;
    try {
      const token = form?.roster ? newRequestId() : undefined;
      const next = form ? encode(owner, form, token) : null;
      if (next === null) localStorage.removeItem(key);
      else localStorage.setItem(key, next);
      raw = next;
      if (form?.roster)
        sessionStorage.setItem(
          key,
          JSON.stringify({
            token,
            roster: form.roster,
            informed: form.informed,
          }),
        );
      else sessionStorage.removeItem(key);
      return "";
    } catch {
      return unavailable;
    }
  }
  return { save, assertCurrent, current };
}

function encode(owner: string, state: Form, token?: string) {
  const { roster: _roster, informed: _informed, ...form } = state;
  return JSON.stringify({ owner, form, token });
}

export type DraftStorage = ReturnType<typeof openDraft>;
