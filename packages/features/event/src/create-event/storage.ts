import { EventTemplateId, JoinPolicy, Uuid, type RosterOverview } from "@jiaoji/schema";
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

type ImportReceipt = { request: string; eventId: string; ids: string[] };
type ConfirmedRoster = { roster: string; receipt: ImportReceipt };

function readRoster(key: string, token: string) {
  try {
    const data = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (data?.token !== token || typeof data.roster !== "string") return;
    const receipt: ImportReceipt | undefined = data.receipt;
    const validReceipt =
      receipt &&
      Uuid.safeParse(receipt.request).success &&
      Uuid.safeParse(receipt.eventId).success &&
      Array.isArray(receipt.ids) &&
      receipt.ids.every((id) => Uuid.safeParse(id).success);
    return {
      roster: data.roster as string,
      informed: data.informed === true,
      receipt: validReceipt ? receipt : undefined,
    };
  } catch {
    // 关闭标签页或禁用会话存储后，不能凭旧的告知记录放行。
  }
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
  let confirmed: ConfirmedRoster | undefined;
  let warning = writable ? "" : unavailable;
  if (raw) {
    try {
      const saved = JSON.parse(raw);
      if (saved?.owner !== owner || !valid(saved.form)) throw new Error();
      const list = saved.token ? readRoster(key, saved.token) : undefined;
      initial = { ...saved.form, roster: list?.roster ?? "", informed: list?.informed ?? false };
      if (list?.receipt) confirmed = { roster: list.roster, receipt: list.receipt };
      warning = saved.token && !list?.roster ? "名单只在原标签页暂存，请重新粘贴并确认。" : "";
    } catch {
      warning = "这份本机草稿读不出来。可以重新填写，之前建好的草稿还在“我的活动”。";
    }
  }
  return {
    initial,
    restored: initial !== empty,
    warning,
    ...writer(owner, raw, writable, confirmed),
  };
}

function entryIds(roster: RosterOverview) {
  return roster.entries.map((row) => row.id).sort();
}

// 仅本标签页能把导入时的整份输入和回读的名单行对应起来。不能凭服务器给的尾号推断手机号相同。
function importHistory(initial?: ConfirmedRoster) {
  let confirmed = initial;
  function remember(form: Form, eventId: string, roster: RosterOverview) {
    confirmed = {
      roster: form.roster,
      receipt: { request: form.request, eventId, ids: entryIds(roster) },
    };
  }
  function receipt(form: Form) {
    if (confirmed?.receipt.request === form.request && confirmed.roster === form.roster)
      return confirmed.receipt;
  }
  function matchesImport(form: Form, eventId: string, roster: RosterOverview) {
    const saved = receipt(form);
    return (
      saved?.eventId === eventId && JSON.stringify(saved.ids) === JSON.stringify(entryIds(roster))
    );
  }
  function forgetOtherRequests(form: Form | null) {
    if (confirmed?.receipt.request !== form?.request) confirmed = undefined;
  }
  const hasImport = (form: Form) => confirmed?.receipt.request === form.request;
  return { remember, receipt, matchesImport, hasImport, forgetOtherRequests };
}

function writeRoster(key: string, form: Form | null, token?: string, receipt?: ImportReceipt) {
  if (!form?.roster) return sessionStorage.removeItem(key);
  const { roster, informed } = form;
  sessionStorage.setItem(key, JSON.stringify({ token, roster, informed, receipt }));
}

function unchanged(key: string, raw: string | null) {
  try {
    return localStorage.getItem(key) === raw;
  } catch {
    return false;
  }
}

function writer(
  owner: string,
  before: string | null,
  enabled: boolean,
  confirmed?: ConfirmedRoster,
) {
  const key = keyFor(owner);
  const history = importHistory(confirmed);
  let raw = before;
  const current = () => !enabled || unchanged(key, raw);
  function assertCurrent() {
    if (!current()) throw new Error(conflict);
  }
  function save(form: Form | null): string {
    history.forgetOtherRequests(form);
    if (!enabled) return unavailable;
    if (!current()) return conflict;
    try {
      const token = form?.roster ? newRequestId() : undefined;
      const next = form ? encode(owner, form, token) : null;
      if (next === null) localStorage.removeItem(key);
      else localStorage.setItem(key, next);
      raw = next;
      writeRoster(key, form, token, form ? history.receipt(form) : undefined);
      return "";
    } catch {
      return unavailable;
    }
  }
  function confirmImport(form: Form, eventId: string, roster: RosterOverview) {
    assertCurrent();
    history.remember(form, eventId, roster);
    return save(form);
  }
  const { matchesImport, hasImport } = history;
  return { save, assertCurrent, current, confirmImport, matchesImport, hasImport };
}

function encode(owner: string, state: Form, token?: string) {
  const { roster: _roster, informed: _informed, ...form } = state;
  return JSON.stringify({ owner, form, token });
}

export type DraftStorage = ReturnType<typeof openDraft>;
