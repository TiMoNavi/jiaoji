import {
  RegistrationDraftInput,
  RegistrationReusable,
  type RegistrationForm,
  type RegistrationProfileFields,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { availableUntil } from "../service/retention";
import type { RosterRuntime } from "../service/runtime";
import type { Transaction } from "../service/types";
import type { AnswerSheet } from "./access";
import { mappedAnswer } from "./mapping";
import { stopped, type Applicant } from "./permissions";
import { formSnapshot, sheetFor } from "./storage";
import { answersComplete } from "./submissions";
import { registrationAnswers as sheets, registrationForms as forms } from "./tables";
import { sameQuestion, validValue } from "./validation";

async function sourceEvents(runtime: RosterRuntime, actor: Applicant) {
  const { items } = await runtime.signups.memberships({ user_id: actor.user_id });
  const current = items.find(({ event_id }) => event_id.toLowerCase() === actor.event_id);
  if ((current?.state ?? null) !== actor.state)
    throw new AppError("forbidden", "本场报名状态已变，请重新打开活动核对资料");
  const deadlines = new Map<string, number>();
  if (actor.state === "active") deadlines.set(actor.event_id, Infinity);
  const others = new Set(
    items.filter(({ state }) => state === "active").map(({ event_id }) => event_id.toLowerCase()),
  );
  others.delete(actor.event_id);
  if (!others.size) return deadlines;
  const { events } = await runtime.events.gates({ event_ids: [...others] });
  for (const { id, status, ends_at, admissions_closed } of events) {
    const source = id.toLowerCase();
    if (!others.has(source) || status !== "published" || admissions_closed) continue;
    const deadline = availableUntil({ status, ends_at });
    if (runtime.clock().getTime() < deadline) deadlines.set(source, deadline);
  }
  return deadlines;
}

// 旧题不能被新题追认成画像来源。停用、改用途或改选项的题也不再自动带出。
function fields(current: RegistrationForm, sheet: AnswerSheet): RegistrationProfileFields {
  const actor = { user_id: sheet.user_id, event_id: current.event_id };
  if (!current.enabled || sheet.status !== "submitted" || !sheet.form.enabled) return {};
  if (!answersComplete(current, actor, sheet)) return {};
  const saved = RegistrationDraftInput.safeParse({
    version: sheet.form.version,
    answers: sheet.answers,
  });
  if (!saved.success) return {};
  const result: RegistrationProfileFields = {};
  for (const { question_id, value } of saved.data.answers) {
    const original = sheet.form.questions.find(({ id }) => id === question_id);
    const latest = current.questions.find(({ id }) => id === question_id);
    if (!original || !latest?.active || !sameQuestion(original, latest)) continue;
    if (validValue(original, value)) Object.assign(result, mappedAnswer(original, value));
  }
  return result;
}

async function latest(tx: Transaction, userId: string, ids: string[]) {
  const records = await tx
    .selectDistinctOn([sheets.eventId], { sheet: sheets, form: forms })
    .from(sheets)
    .innerJoin(forms, and(eq(forms.eventId, sheets.eventId), eq(forms.version, sheets.version)))
    .where(
      and(eq(sheets.userId, userId), inArray(sheets.eventId, ids), isNotNull(sheets.submissionId)),
    )
    .orderBy(sheets.eventId, desc(sheets.version));
  if (!records.length) return [];
  const versions = await tx
    .selectDistinctOn([forms.eventId])
    .from(forms)
    .where(
      inArray(
        forms.eventId,
        records.map(({ sheet }) => sheet.eventId),
      ),
    )
    .orderBy(forms.eventId, desc(forms.version));
  const current = new Map(versions.map((form) => [form.eventId, formSnapshot(form)]));
  return records.map(({ sheet, form }) => {
    const version = current.get(sheet.eventId);
    const data = version ? fields(version, sheetFor(formSnapshot(form), sheet)) : {};
    return { eventId: sheet.eventId, time: sheet.updatedAt.getTime(), data };
  });
}

export async function reusable(
  runtime: RosterRuntime,
  actor: Applicant,
): Promise<RegistrationReusable> {
  if (actor.historyOnly) throw stopped();
  try {
    const sources = await sourceEvents(runtime, actor);
    const result: RegistrationReusable = { user_id: actor.user_id, current: {}, previous: {} };
    if (!sources.size) return result;
    const records = await runtime.db.transaction(
      (tx) => latest(tx, actor.user_id, [...sources.keys()]),
      { isolationLevel: "repeatable read", accessMode: "read only" },
    );
    const now = runtime.clock().getTime();
    // 每项分别沿用最近一次明确回答的内容，不能把旧场回答写入本场答卷。
    for (const { eventId, data } of records.sort((a, b) => a.time - b.time)) {
      if (now >= (sources.get(eventId) ?? 0)) continue;
      Object.assign(eventId === actor.event_id ? result.current : result.previous, data);
    }
    return RegistrationReusable.parse(result);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("unavailable", "暂时无法核对你填过的资料，请稍后再试");
  }
}
