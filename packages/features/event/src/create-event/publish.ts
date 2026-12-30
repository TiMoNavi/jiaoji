import { api, ApiFailure } from "@jiaoji/api-client";
import {
  EventAutofill,
  EventCreate,
  RegistrationFormResult,
  RosterImported,
  RosterOverview,
  type OwnedEvent,
  RegistrationQuestion,
} from "@jiaoji/schema";
import { draftOwner } from "@jiaoji/web-kit/creation-draft";
import { changeForm, loadForm } from "../enrollment/data";
import { eventInfo, missing, questionChoices, selected, type Form } from "./model";
import { parseInvitees, matchesRoster, rosterPacket, type Invitee } from "./roster";
import { readOwnedEvent } from "./response";
import type { DraftStorage } from "./storage";

type Action = { owner: string; signal: AbortSignal; assertCurrent: () => void };
type Submission = Action & {
  storage: Pick<DraftStorage, "confirmImport" | "matchesImport" | "hasImport">;
  warn: (message: string) => void;
};
const timeout = (signal: AbortSignal, ms = 15000) =>
  AbortSignal.any([signal, AbortSignal.timeout(ms)]);

async function guard(action: Action) {
  action.assertCurrent();
  await draftOwner(timeout(action.signal), action.owner);
  action.signal.throwIfAborted();
  action.assertCurrent();
}

export async function autofill(idea: string, action: Action) {
  if (idea.trim().length < 2) throw new Error("先说一句你想办什么活动。");
  await guard(action);
  const response = await api<{ fill?: unknown }>(
    "/events/ai-draft",
    "POST",
    { idea: idea.trim() },
    timeout(action.signal, 45000),
  );
  await guard(action);
  const result = EventAutofill.safeParse(response?.fill);
  if (!result.success || !Object.values(result.data).some(Boolean))
    throw new Error("没有读到能确定的内容。可以换个说法，或直接填写。");
  return result.data;
}

function prepared(form: Form) {
  const template = selected(form);
  if (form.step !== 3 || !template || !form.join || missing(form).length)
    throw new Error("请核对名称、时间、地点和谁能来。");
  const result = EventCreate.safeParse({
    ...eventInfo(form),
    kind: template.kind,
    join_policy: form.join,
    request_id: form.request,
    template_id: template.id,
  });
  if (!result.success) throw new Error("活动信息不完整，请检查输入后重试。");
  return result.data;
}

export class DraftConflict extends Error {
  readonly href: string;

  constructor(
    readonly eventId: string | undefined,
    message: string,
  ) {
    super(message + " 已保留当前填写，请先核对原活动。");
    this.href = eventId ? "/organizer/" + eventId : "/events";
  }
}

function checkIdentity(event: OwnedEvent) {
  if (!event.is_owner) throw new Error("只有创建者本人可以发布。请核对登录账号。");
  if (event.status === "cancelled") throw new DraftConflict(event.id, "原活动已取消。");
  if (event.status === "published" && !event.code)
    throw new DraftConflict(event.id, "活动已发布，暂未取到邀请码。");
  return event;
}

function checkDraft(event: OwnedEvent, form: Form) {
  const template = selected(form)!;
  const info = eventInfo(form);
  const keys = Object.keys(info) as (keyof typeof info)[];
  if (
    event.pending ||
    event.kind !== template.kind ||
    (event.template_id && event.template_id !== template.id) ||
    event.join_policy !== form.join ||
    event.join_deadline ||
    event.registration_paused ||
    keys.some((key) => JSON.stringify(info[key]) !== JSON.stringify(event.info[key]))
  )
    throw new DraftConflict(
      event.id,
      event.status === "published" ? "上次已发布，内容和现在不同。" : "原稿与当前预览不一致。",
    );
}

function questionsFor(form: Form): RegistrationQuestion[] {
  if (form.join !== "approval") return [];
  return questionChoices
    .filter((q) => form.questions.includes(q.id))
    .map((q) =>
      RegistrationQuestion.parse({
        ...q,
        kind: "short_text",
        target: "organizer",
        required: true,
        active: true,
      }),
    );
}

function mismatch(event: OwnedEvent, detail: string): never {
  const prefix = event.status === "published" ? "活动已发布，但" : "";
  throw new DraftConflict(event.id, prefix + detail);
}

function questionsToSave(
  event: OwnedEvent,
  result: unknown,
  questions: RegistrationQuestion[],
  canConfigure: boolean,
) {
  const data = RegistrationFormResult.safeParse(result);
  if (!data.success) throw new Error("报名题还没核对好，请重试。");
  const form = data.data.form;
  if (!form && (!questions.length || canConfigure)) return questions;
  if (
    !form ||
    form.event_id !== event.id ||
    !form.enabled ||
    JSON.stringify(form.questions) !== JSON.stringify(questions)
  )
    mismatch(event, "报名题有变化，和当前预览不同。");
  return [];
}

function rowsToImport(
  event: OwnedEvent,
  form: Form,
  existing: RosterOverview,
  storage: Submission["storage"],
  canConfigure: boolean,
) {
  const rows = form.join === "roster" ? parseInvitees(form.roster).rows : [];
  if (!existing.total && !existing.entries.length && !storage.hasImport(form)) {
    if (!rows.length || canConfigure) return rows;
  }
  if (!matchesRoster(rows, existing, event.status === "published"))
    mismatch(event, "原名单与本次输入不同。");
  if (!storage.matchesImport(form, event.id, existing))
    mismatch(event, "名单没有全部核对通过，无法确认原名单的完整凭据。");
  return [];
}

async function rosterAt(base: string, signal: AbortSignal) {
  const data = RosterOverview.safeParse(await api(base, "GET", undefined, timeout(signal)));
  if (!data.success) throw new Error("名单还没核对好，请重试。");
  return data.data;
}

async function importRoster(eventId: string, form: Form, rows: Invitee[], action: Submission) {
  const base = "/events/" + eventId + "/roster";
  const packet = rosterPacket(rows, form.informed);
  const saved = RosterImported.safeParse(
    await api(base + "/import", "POST", packet, timeout(action.signal, 30000)),
  );
  if (!saved.success) throw new Error("未收到名单导入结果，请重试。");
  const { added, updated, skipped, issues } = saved.data;
  if (issues.length)
    throw new DraftConflict(
      eventId,
      "请检查名单第 " + (issues[0].row - 1) + " 行。" + issues[0].message,
    );
  const current = await rosterAt(base, action.signal);
  if (skipped || updated || added !== rows.length || !matchesRoster(rows, current))
    throw new DraftConflict(eventId, "名单没有全部核对通过，本次没有发布。");
  await guard(action);
  action.warn(action.storage.confirmImport(form, eventId, current));
}

async function readLatest(eventId: string, form: Form, action: Action) {
  const base = "/events/" + eventId;
  const latest = checkIdentity(
    readOwnedEvent(await api(base, "GET", undefined, timeout(action.signal)), eventId),
  );
  checkDraft(latest, form);
  return latest;
}

// 先同时核对两处，避免问卷已经写入才发现名单不一致。仅空草稿可以补齐缺项。
async function registration(event: OwnedEvent, form: Form, action: Submission, setup = false) {
  const [result, existing] = await Promise.all([
    loadForm(event.id),
    rosterAt("/events/" + event.id + "/roster", action.signal),
  ]);
  const canConfigure = setup && event.status === "draft";
  const questions = questionsToSave(event, result, questionsFor(form), canConfigure);
  const rows = rowsToImport(event, form, existing, action.storage, canConfigure);
  return { questions, rows };
}

async function publishOriginal(event: OwnedEvent, form: Form, action: Submission) {
  const { questions, rows } = await registration(event, form, action, true);
  if (questions.length || rows.length) {
    const current = await readLatest(event.id, form, action);
    if (current.status === "published") return current;
    await guard(action);
    if (questions.length) {
      const saved = await changeForm(event.id, { version: 0, enabled: true, questions });
      questionsToSave(current, saved, questions, false);
    }
    if (rows.length) await importRoster(event.id, form, rows, action);
  }
  const latest = await readLatest(event.id, form, action);
  if (latest.status === "published") return latest;
  await registration(latest, form, action);
  await guard(action);
  return sendPublication(event.id, action);
}

async function sendPublication(eventId: string, action: Action) {
  try {
    const path = "/events/" + eventId + "/publish";
    const result = await api(path, "POST", undefined, timeout(action.signal));
    const saved = checkIdentity(readOwnedEvent(result, eventId));
    if (saved.status !== "published") throw new DraftConflict(eventId, "暂时没能确认发布结果。");
    return saved;
  } catch (error) {
    if (error instanceof ApiFailure && error.code === "network")
      throw new DraftConflict(eventId, "网络中断或响应不完整，活动可能已经发布。");
    throw error;
  }
}

async function reserve(body: EventCreate, action: Action) {
  try {
    const input = { ...body, expected_user_id: action.owner };
    return checkIdentity(
      readOwnedEvent(await api("/events", "POST", input, timeout(action.signal))),
    );
  } catch (error) {
    if (error instanceof ApiFailure && error.code === "conflict")
      throw new DraftConflict(undefined, "创建时遇到冲突，原活动可能已建立。");
    throw error;
  }
}

// 仅本人点“发布”进入这条链路。重试靠原请求编号找回活动，不采用浏览器存的场次编号。
export async function publishEvent(form: Form, action: Submission) {
  const body = prepared(form);
  await guard(action);
  const event = await reserve(body, action);
  checkDraft(event, form);
  const saved = event.status === "published" ? event : await publishOriginal(event, form, action);
  checkDraft(saved, form);
  try {
    await registration(saved, form, action);
  } catch (error) {
    if (error instanceof DraftConflict) throw error;
    throw new DraftConflict(saved.id, "活动已发布，暂时无法核对报名题和名单。");
  }
  await guard(action);
  return saved;
}
