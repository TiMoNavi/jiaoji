import { api } from "@jiaoji/api-client";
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
import { parseInvitees, matchesRoster, rosterPacket } from "./roster";
import { readOwnedEvent } from "./response";

type Action = { owner: string; signal: AbortSignal; assertCurrent: () => void };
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
  constructor(
    readonly eventId: string,
    message: string,
  ) {
    super(message + " 请打开原活动核对，或保留它另办一场。");
  }
}

function checkIdentity(event: OwnedEvent) {
  if (!event.is_owner) throw new Error("只有创建者本人可以发布。请核对登录账号。");
  if (event.status === "cancelled") throw new Error("活动已取消，请回到我的活动核对。");
  if (event.status === "published" && !event.code) throw new Error("暂未取到邀请码，请重试。");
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
      event.status === "published"
        ? "上次已发布，内容和现在不同。"
        : "原稿与当前预览不一致，本次没有发布。",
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

function sameQuestions(eventId: string, result: unknown, questions: RegistrationQuestion[]) {
  const data = RegistrationFormResult.safeParse(result);
  if (!data.success) throw new Error("报名题还没核对好，请重试。");
  const form = data.data.form;
  if (!form) return false;
  if (
    form.event_id !== eventId ||
    !form.enabled ||
    JSON.stringify(form.questions) !== JSON.stringify(questions)
  )
    throw new DraftConflict(eventId, "报名题有变化，本次没有发布。");
  return true;
}

async function configureQuestions(eventId: string, form: Form, action: Action) {
  const questions = questionsFor(form);
  if (sameQuestions(eventId, await loadForm(eventId), questions) || !questions.length) return;
  await guard(action);
  const saved = await changeForm(eventId, { version: 0, enabled: true, questions });
  if (!sameQuestions(eventId, saved, questions)) throw new Error("报名题没有保存好，请重试。");
}

async function rosterAt(base: string, signal: AbortSignal) {
  const data = RosterOverview.safeParse(await api(base, "GET", undefined, timeout(signal)));
  if (!data.success) throw new Error("名单还没核对好，请重试。");
  return data.data;
}

async function configureRoster(eventId: string, form: Form, action: Action) {
  const base = "/events/" + eventId + "/roster";
  const rows = form.join === "roster" ? parseInvitees(form.roster).rows : [];
  const existing = await rosterAt(base, action.signal);
  if ((existing.total || existing.entries.length) && !matchesRoster(rows, existing))
    throw new DraftConflict(eventId, "原名单与本次输入不同，本次没有发布。");
  if (!rows.length) return;
  await guard(action);
  // 复传原始凭据，防止只比较手机号后四位时误用同名、同尾号的旧行。
  const packet = rosterPacket(rows, form.informed);
  const saved = RosterImported.safeParse(
    await api(base + "/import", "POST", packet, timeout(action.signal, 30000)),
  );
  if (!saved.success) throw new Error("未收到名单导入结果，请重试。");
  const { added, updated, skipped, issues } = saved.data;
  if (issues.length)
    throw new Error("请检查名单第 " + (issues[0].row - 1) + " 行。" + issues[0].message);
  if (
    skipped ||
    (existing.total > 0 && added > 0) ||
    added + updated !== rows.length ||
    !matchesRoster(rows, await rosterAt(base, action.signal))
  )
    throw new DraftConflict(eventId, "名单没有全部核对通过，本次没有发布。");
}

async function publishOriginal(event: OwnedEvent, form: Form, action: Action) {
  checkDraft(event, form);
  const base = "/events/" + event.id;
  await configureQuestions(event.id, form, action);
  await configureRoster(event.id, form, action);
  await guard(action);
  const latest = checkIdentity(
    readOwnedEvent(await api(base, "GET", undefined, timeout(action.signal)), event.id),
  );
  checkDraft(latest, form);
  if (latest.status === "published") return latest;
  action.signal.throwIfAborted();
  action.assertCurrent();
  const result = await api(base + "/publish", "POST", undefined, timeout(action.signal));
  const saved = checkIdentity(readOwnedEvent(result, event.id));
  if (saved.status !== "published") throw new Error("暂时没能确认发布结果，请重试。");
  return saved;
}

// 仅本人点“发布”进入这条链路。重试靠原请求编号找回草稿，不采用浏览器存的场次编号。
export async function publishEvent(form: Form, action: Action) {
  const body = prepared(form);
  await guard(action);
  const response = await api(
    "/events",
    "POST",
    { ...body, expected_user_id: action.owner },
    timeout(action.signal),
  );
  const event = checkIdentity(readOwnedEvent(response));
  if (event.status === "published") checkDraft(event, form);
  const saved = event.status === "published" ? event : await publishOriginal(event, form, action);
  await guard(action);
  return saved;
}
