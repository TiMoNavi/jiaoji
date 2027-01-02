import { EventTemplateId, JoinPolicy, Uuid, type RosterOverview } from "@jiaoji/schema";
import { newRequestId } from "@jiaoji/web-kit/lib/utils";
import {
  clearOtherEventRosters,
  eventDraftKey as keyFor,
  LOGOUT_SIGNAL,
} from "@jiaoji/web-kit/lib/session";
import { blank, entryLabels, questionChoices, type Form } from "./model";

export type Publication = "possible" | "confirmed";
const unavailable = "浏览器不能暂存草稿，请留在本页完成发布。";
const conflict = "另一页改过这份草稿，请刷新后再继续。";

function valid(form: Form) {
  if (!form || !Uuid.safeParse(form.request).success || ![1, 2, 3].includes(form.step))
    return false;
  if (form.template !== null && !EventTemplateId.safeParse(form.template).success) return false;
  if (form.join !== null && !JoinPolicy.safeParse(form.join).success) return false;
  if (form.joinChosen !== undefined && typeof form.joinChosen !== "boolean") return false;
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
  if (
    form.rough !== undefined &&
    !(Array.isArray(form.rough) && form.rough.every((key) => key === "time" || key === "capacity"))
  )
    return false;
  return validFields(form);
}

function validFields(form: Form) {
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

type ImportReceipt = { request: string; eventId: string; server: string; ids: string[] | null };
type ConfirmedRoster = { roster: string; receipt: ImportReceipt };

function readRoster(key: string, token: string) {
  try {
    const data = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (data?.token !== token || typeof data.roster !== "string") return;
    if ((data.logout ?? null) !== localStorage.getItem(LOGOUT_SIGNAL)) {
      sessionStorage.removeItem(key);
      return;
    }
    const receipt: ImportReceipt | undefined = data.receipt;
    const validReceipt =
      receipt &&
      Uuid.safeParse(receipt.request).success &&
      Uuid.safeParse(receipt.eventId).success &&
      Uuid.safeParse(receipt.server).success &&
      (receipt.ids === null ||
        (Array.isArray(receipt.ids) && receipt.ids.every((id) => Uuid.safeParse(id).success)));
    return {
      roster: data.roster as string,
      informed: data.informed === true,
      receipt: validReceipt ? receipt : undefined,
    };
  } catch {
    // 关闭标签页或禁用会话存储后，不能凭旧的告知记录放行。
  }
}

function localRecord(key: string) {
  try {
    return { raw: localStorage.getItem(key), writable: true };
  } catch {
    return { raw: null, writable: false };
  }
}

export function openDraft(owner: string) {
  clearOtherEventRosters(owner);
  const key = keyFor(owner);
  const empty = blank();
  const { raw, writable } = localRecord(key);
  let initial = empty;
  let confirmed: ConfirmedRoster | undefined;
  let attempted: string | undefined;
  let publication: Publication | undefined;
  let warning = writable ? "" : unavailable;
  if (raw) {
    try {
      const saved = JSON.parse(raw);
      if (saved?.owner !== owner || !valid(saved.form)) throw new Error();
      const list = saved.token ? readRoster(key, saved.token) : undefined;
      initial = {
        ...empty,
        ...saved.form,
        roster: list?.roster ?? "",
        informed: list?.informed ?? false,
      };
      if (list?.receipt) confirmed = { roster: list.roster, receipt: list.receipt };
      if (saved.importAttempted === true || list?.receipt) attempted = initial.request;
      if (saved.publication === "confirmed" || saved.publication === "possible")
        publication = saved.publication;
      warning = saved.token && !list?.roster ? "名单只在原标签页暂存，请重新粘贴并确认。" : "";
    } catch {
      warning = "这份本机草稿读不出来。可以重新填写，之前建好的草稿还在“我的活动”。";
    }
  }
  return {
    initial,
    publication,
    restored: initial !== empty,
    warning,
    ...writer(owner, raw, writable, importHistory(confirmed, attempted)),
  };
}

function entryIds(roster: RosterOverview) {
  return roster.entries.map((row) => row.id).sort();
}

// 仅本标签页能把导入时的整份输入和回读的名单行对应起来。不能凭服务器给的尾号推断手机号相同。
function importHistory(initial?: ConfirmedRoster, attempted?: string) {
  let confirmed = initial;
  function remember(form: Form, eventId: string, server: string, roster?: RosterOverview) {
    attempted = form.request;
    confirmed = {
      roster: form.roster,
      receipt: { request: form.request, eventId, ids: roster ? entryIds(roster) : null, server },
    };
  }
  function receipt(form: Form) {
    if (confirmed?.receipt.request === form.request && confirmed.roster === form.roster)
      return confirmed.receipt;
  }
  function verifiedReceipt(form: Form, eventId: string, roster: RosterOverview) {
    const saved = receipt(form);
    if (
      saved?.eventId !== eventId ||
      (saved.ids && JSON.stringify(saved.ids) !== JSON.stringify(entryIds(roster)))
    )
      return null;
    return saved.server;
  }
  function forgetOtherRequests(form: Form | null) {
    if (confirmed?.receipt.request !== form?.request) confirmed = undefined;
    if (attempted !== form?.request) attempted = undefined;
  }
  function markAttempt(request?: string) {
    attempted = request;
  }
  const hasImport = (form: Form) => attempted === form.request;
  return { remember, receipt, verifiedReceipt, hasImport, forgetOtherRequests, markAttempt };
}

function writeRoster(key: string, form: Form | null, token?: string, receipt?: ImportReceipt) {
  if (!form?.roster) return sessionStorage.removeItem(key);
  const { roster, informed } = form;
  const logout = localStorage.getItem(LOGOUT_SIGNAL);
  sessionStorage.setItem(key, JSON.stringify({ token, roster, informed, receipt, logout }));
}

function unchanged(key: string, raw: string | null, logout: string | null) {
  try {
    return localStorage.getItem(key) === raw && localStorage.getItem(LOGOUT_SIGNAL) === logout;
  } catch {
    return false;
  }
}

function persistence(
  owner: string,
  before: string | null,
  enabled: boolean,
  history: ReturnType<typeof importHistory>,
) {
  const key = keyFor(owner);
  let raw = before;
  const logout = localRecord(LOGOUT_SIGNAL).raw;
  let revoked = false;
  const revokeAccess = () => {
    revoked = true;
  };
  const current = () => !revoked && (!enabled || unchanged(key, raw, logout));
  function assertCurrent() {
    if (!current()) throw new Error(conflict);
  }
  function save(form: Form | null, publication?: Publication): string {
    history.forgetOtherRequests(form);
    if (!enabled) return unavailable;
    if (!current()) return conflict;
    try {
      const token = form?.roster ? newRequestId() : undefined;
      const next = form ? encode(owner, form, history.hasImport(form), token, publication) : null;
      if (next === null) localStorage.removeItem(key);
      else localStorage.setItem(key, next);
      raw = next;
      writeRoster(key, form, token, form ? history.receipt(form) : undefined);
      return "";
    } catch {
      return unavailable;
    }
  }
  return { save, assertCurrent, current, revokeAccess };
}

function removeRoster(owner: string, history: ReturnType<typeof importHistory>) {
  history.forgetOtherRequests(null);
  try {
    sessionStorage.removeItem(keyFor(owner));
  } catch {
    return unavailable;
  }
  return "";
}

function writer(
  owner: string,
  before: string | null,
  enabled: boolean,
  history: ReturnType<typeof importHistory>,
) {
  const store = persistence(owner, before, enabled, history);
  function confirmImport(form: Form, eventId: string, server: string, roster?: RosterOverview) {
    store.assertCurrent();
    history.remember(form, eventId, server, roster);
    return store.save(form);
  }
  function markImport(form: Form, attempted: boolean) {
    store.assertCurrent();
    history.markAttempt(attempted ? form.request : undefined);
    return store.save(form);
  }
  const clearRoster = () => removeRoster(owner, history);
  function revoke() {
    store.revokeAccess();
    clearRoster();
  }
  return {
    save: store.save,
    assertCurrent: store.assertCurrent,
    current: store.current,
    confirmImport,
    verifiedReceipt: history.verifiedReceipt,
    hasImport: history.hasImport,
    markImport,
    clearRoster,
    revoke,
  };
}

function encode(
  owner: string,
  state: Form,
  importAttempted: boolean,
  token?: string,
  publication?: Publication,
) {
  const { roster: _roster, informed: _informed, ...form } = state;
  return JSON.stringify({ owner, form, token, importAttempted, publication });
}

export type DraftStorage = ReturnType<typeof openDraft>;
