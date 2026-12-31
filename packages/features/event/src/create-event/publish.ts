import { api, ApiFailure } from "@jiaoji/api-client";
import {
  EventAutofill,
  EventCreate,
  type ExpectedRegistration,
  PublishPreview,
  RegistrationFormResult,
  RosterImported,
  RosterOverview,
  type OwnedEvent,
  RegistrationQuestion,
} from "@jiaoji/schema";
import { accessDenied, checkAccess, guard, readBoth, recheck, type Action } from "./account";
import { changeForm, loadForm } from "../enrollment/data";
import { eventInfo, missing, questionChoices, selected, type Form } from "./model";
import { parseInvitees, matchesRoster, rosterPacket, type Invitee } from "./roster";
import { readOwnedEvent } from "./response";
import type { DraftStorage } from "./storage";

type Submission = Action & {
  storage: Pick<DraftStorage, "confirmImport" | "verifiedReceipt" | "hasImport" | "markImport">;
  warn: (message: string) => void;
  onPublication?: (result?: "possible" | "confirmed") => void;
};
const timeout = (signal: AbortSignal, ms = 15000) =>
  AbortSignal.any([signal, AbortSignal.timeout(ms)]);

export async function autofill(idea: string, action: Action) {
  if (idea.trim().length < 2) throw new Error("先说一句你想办什么活动。");
  await guard(action);
  const response = await checkAccess(
    action,
    api<{ fill?: unknown }>(
      "/events/ai-draft",
      "POST",
      { idea: idea.trim() },
      timeout(action.signal, 45000),
    ),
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
    readonly publication: "conflict" | "possible" | "confirmed" = "conflict",
  ) {
    super(message + " 已保留当前填写，请先核对原活动。");
    this.href = eventId ? "/organizer/" + eventId : "/events";
  }
}

async function checkIdentity(event: OwnedEvent, action: Action) {
  action.signal.throwIfAborted();
  if (!event.is_owner) await recheck(action);
  if (event.status === "published" && !event.is_owner)
    throw new DraftConflict(undefined, "活动已发布，请用创建者账号查看。", "confirmed");
  if (!event.is_owner) throw new Error("只有创建者本人可以发布。请核对登录账号。");
  if (event.status === "cancelled") throw new DraftConflict(event.id, "原活动已取消。");
  if (event.status === "published" && !event.code)
    throw new DraftConflict(event.id, "活动已发布，暂未取到邀请码。", "confirmed");
  return event;
}

// 仅比较已解析的 JSON 数据，数组保留顺序，对象字段允许不同顺序。
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const entries = Object.entries(a);
  return (
    entries.length === Object.keys(b).length &&
    entries.every(([key, value]) => Object.hasOwn(b, key) && sameValue(value, Reflect.get(b, key)))
  );
}

function checkDraft(event: OwnedEvent, form: Form) {
  const template = selected(form)!;
  if (
    event.pending ||
    event.kind !== template.kind ||
    event.template_id !== template.id ||
    event.join_policy !== form.join ||
    event.join_deadline ||
    event.registration_paused ||
    !sameValue(eventInfo(form), event.info)
  )
    throw new DraftConflict(
      event.id,
      event.status === "published" ? "上次已发布，内容和现在不同。" : "原稿与当前预览不一致。",
      event.status === "published" ? "confirmed" : "conflict",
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
  throw new DraftConflict(event.id, prefix + detail, prefix ? "confirmed" : "conflict");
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
  if (!form && (!questions.length || canConfigure)) return { questions, version: 0 };
  if (
    !form ||
    !questions.length ||
    form.event_id !== event.id ||
    !form.enabled ||
    !sameValue(form.questions, questions)
  )
    mismatch(event, "报名题有变化，和当前预览不同。");
  // 三屏只能从空问卷写入第一版。找回已发布场次时没有上一次响应，也要拒绝同题新版。
  if (form.version !== 1) mismatch(event, "报名题版本有变化。");
  return { questions: [], version: form.version };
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
    if (
      existing.roster_receipt ||
      existing.methods.length ||
      !existing.admits ||
      existing.claimed ||
      existing.awaiting
    )
      mismatch(event, "原名单的设置和预览不同。");
    if (!rows.length || canConfigure) return { rows, receipt: null };
  }
  if (!matchesRoster(rows, existing, event.status === "published"))
    mismatch(event, "原名单与本次输入不同。");
  const receipt = storage.verifiedReceipt(form, event.id, existing);
  if (!receipt || (event.status === "published" && existing.roster_receipt !== receipt))
    mismatch(event, "名单没有全部核对通过，请先查看原名单的导入记录。");
  return { rows: [], receipt };
}

async function rosterAt(base: string, signal: AbortSignal) {
  const data = RosterOverview.safeParse(await api(base, "GET", undefined, timeout(signal)));
  if (!data.success) throw new Error("名单还没核对好，请重试。");
  return data.data;
}

function initialSetup(form: Form, action: Action) {
  return { expected_user_id: action.owner, request_id: form.request };
}

async function sendRoster(base: string, form: Form, rows: Invitee[], action: Submission) {
  const packet = {
    ...rosterPacket(rows, form.informed),
    initial_setup: initialSetup(form, action),
  };
  // 先记下已发起导入，避免请求断线、查到空名单时再次追加。
  action.warn(action.storage.markImport(form, true));
  try {
    return RosterImported.safeParse(
      await api(base + "/import", "POST", packet, timeout(action.signal, 30000)),
    );
  } catch (error) {
    // 新接口明确拒绝整批时没有任何写入，用户可以更正后在同一原稿继续。
    const invalid = error instanceof ApiFailure && error.code === "validation_failed";
    if (!action.signal.aborted && (invalid || accessDenied(error)))
      action.warn(action.storage.markImport(form, false));
    throw error;
  }
}

async function importRoster(eventId: string, form: Form, rows: Invitee[], action: Submission) {
  const base = "/events/" + eventId + "/roster";
  const saved = await sendRoster(base, form, rows, action);
  action.signal.throwIfAborted();
  if (!saved.success) throw new DraftConflict(eventId, "未收到完整的名单导入结果。");
  const { added, updated, skipped, issues, roster_receipt } = saved.data;
  if (issues.length) {
    if (!added && !updated) action.warn(action.storage.markImport(form, false));
    throw new DraftConflict(
      eventId,
      "请检查名单第 " + (issues[0].row - 1) + " 行。" + issues[0].message,
    );
  }
  if (!roster_receipt) throw new DraftConflict(eventId, "未收到名单导入回执，无法核对原名单。");
  if (skipped || updated || added !== rows.length)
    throw new DraftConflict(eventId, "名单没有全部核对通过，本次没有发布。");
  // 后续回读可能断线。先记住导入响应，绝不从名单查询中补造丢失的回执。
  action.warn(action.storage.confirmImport(form, eventId, roster_receipt));
  const current = await rosterAt(base, action.signal);
  if (!matchesRoster(rows, current))
    throw new DraftConflict(eventId, "名单没有全部核对通过，本次没有发布。");
  await guard(action);
  action.warn(action.storage.confirmImport(form, eventId, roster_receipt, current));
  return roster_receipt;
}

async function readLatest(eventId: string, form: Form, action: Action) {
  const base = "/events/" + eventId;
  const latest = await checkIdentity(
    readOwnedEvent(await api(base, "GET", undefined, timeout(action.signal)), eventId),
    action,
  );
  checkDraft(latest, form);
  return latest;
}

// 先同时核对两处，避免问卷已经写入才发现名单不一致。仅空草稿可以补齐缺项。
async function registration(
  event: OwnedEvent,
  form: Form,
  action: Submission,
  setup = false,
  expected?: ExpectedRegistration,
) {
  const [result, existing] = await readBoth(
    action,
    loadForm(event.id, action.signal),
    rosterAt("/events/" + event.id + "/roster", action.signal),
  );
  const canConfigure = setup && event.status === "draft";
  const { questions, version } = questionsToSave(event, result, questionsFor(form), canConfigure);
  const { rows, receipt } = rowsToImport(event, form, existing, action.storage, canConfigure);
  if (expected && expected.form_version !== version) mismatch(event, "报名题版本有变化。");
  if (expected && expected.roster_receipt !== receipt) mismatch(event, "原名单有变化。");
  return { questions, rows, proof: { form_version: version, roster_receipt: receipt } };
}

async function publishOriginal(event: OwnedEvent, form: Form, action: Submission) {
  const { questions, rows, proof } = await registration(event, form, action, true);
  if (questions.length || rows.length) {
    const current = await readLatest(event.id, form, action);
    if (current.status === "published") return { saved: current };
    await guard(action);
    if (questions.length) {
      const input = {
        version: 0,
        enabled: true,
        questions,
        initial_setup: initialSetup(form, action),
      };
      const saved = await changeForm(event.id, input, action.signal);
      proof.form_version = questionsToSave(current, saved, questions, false).version;
    }
    if (rows.length) proof.roster_receipt = await importRoster(event.id, form, rows, action);
  }
  const latest = await readLatest(event.id, form, action);
  if (latest.status === "published") return { saved: latest, proof };
  await registration(latest, form, action, false, proof);
  await guard(action);
  const preview = PublishPreview.parse({
    ...initialSetup(form, action),
    template_id: form.template,
    join_policy: form.join,
    info: eventInfo(form),
    registration: proof,
  });
  return { saved: await sendPublication(event.id, preview, action), proof };
}

async function sendPublication(eventId: string, preview: PublishPreview, action: Submission) {
  try {
    const path = "/events/" + eventId + "/publish";
    action.onPublication?.("possible");
    const result = await api(path, "POST", preview, timeout(action.signal));
    const saved = await checkIdentity(readOwnedEvent(result, eventId), action);
    if (saved.status !== "published")
      throw new DraftConflict(eventId, "暂时没能确认发布结果。", "possible");
    return saved;
  } catch (error) {
    // 仅明确拒绝才撤回“可能已发布”，不能让后续的身份补查改变本次请求的结果。
    if (accessDenied(error)) action.onPublication?.();
    if (error instanceof ApiFailure && ["network", "internal", "unavailable"].includes(error.code))
      throw new DraftConflict(eventId, "网络中断或响应不完整，活动可能已经发布。", "possible");
    throw error;
  }
}

async function reserve(body: EventCreate, action: Action) {
  try {
    const input = { ...body, expected_user_id: action.owner };
    return checkIdentity(
      readOwnedEvent(
        await checkAccess(action, api("/events", "POST", input, timeout(action.signal))),
      ),
      action,
    );
  } catch (error) {
    if (error instanceof ApiFailure && error.code === "conflict")
      throw new DraftConflict(undefined, "创建时遇到冲突，原活动可能已建立。");
    throw error;
  }
}

async function verifiedInvitation(
  saved: OwnedEvent,
  form: Form,
  action: Submission,
  proof?: ExpectedRegistration,
) {
  action.onPublication?.("confirmed");
  checkDraft(saved, form);
  let latest: OwnedEvent;
  try {
    await checkAccess(action, registration(saved, form, action, false, proof));
    latest = await checkAccess(action, readLatest(saved.id, form, action));
    if (latest.status !== "published" || latest.code !== saved.code)
      mismatch(saved, "邀请信息已经变化。");
  } catch (error) {
    if (error instanceof DraftConflict && error.publication === "confirmed") throw error;
    throw new DraftConflict(saved.id, "活动已发布，暂时无法核对最新资料和报名设置。", "confirmed");
  }
  try {
    await guard(action);
  } catch {
    throw new DraftConflict(
      saved.id,
      "活动已发布，暂时无法核对登录账号和原稿，请用原账号查看。",
      "confirmed",
    );
  }
  // 发布到回读之间可能已经有人占到最后一个名额。
  return latest;
}

// 仅本人点“发布”进入这条链路。重试靠原请求编号找回活动，不采用浏览器存的场次编号。
export async function publishEvent(form: Form, action: Submission) {
  const body = prepared(form);
  await guard(action);
  const event = await reserve(body, action);
  if (event.status === "published") return verifiedInvitation(event, form, action);
  checkDraft(event, form);
  try {
    const { saved, proof } = await checkAccess(action, publishOriginal(event, form, action));
    return verifiedInvitation(saved, form, action, proof);
  } catch (error) {
    if (accessDenied(error) && error.code !== "unauthorized") {
      const message =
        error.code === "conflict" ? "原活动或报名资料有变化。" : "暂时无法操作原活动。";
      throw new DraftConflict(event.id, message);
    }
    if (error instanceof ApiFailure && error.code === "network" && action.storage.hasImport(form))
      throw new DraftConflict(event.id, "网络中断，暂时无法核对原名单，请先查看导入结果。");
    throw error;
  }
}
