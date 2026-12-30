import type { RegistrationForm, RegistrationMine, RegistrationSubmissions } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, eq, isNotNull } from "drizzle-orm";
import { accessLog, entries } from "../db";
import { lockedManager } from "../service/access";
import { assertRetained } from "../service/retention";
import { lockedApplicant, stopped, type Applicant, type FormManager } from "./permissions";
import { rosterTransaction } from "../service/locking";
import type { RosterRuntime } from "../service/runtime";
import type { Transaction } from "../service/types";
import { readAnswers, readPrefill, type FormActor, type FormPrefill } from "./access";
import { completeFor, formAt, mySheet, sheetFor, submittedVersions } from "./storage";
import { registrationAnswers as sheets } from "./tables";
import { verifiedPrefill } from "./clearance";

export async function prefillFor(
  tx: Transaction,
  form: RegistrationForm,
  actor: FormActor,
): Promise<FormPrefill | null> {
  const mapped = form.questions.flatMap((question) => {
    if (!question.active || question.kind !== "short_text" || !question.prefill_field) return [];
    return [{ id: question.id, field: question.prefill_field }];
  });
  if (!form.enabled || !mapped.length) return null;
  const [entry] = await tx
    .select({ prefill: entries.prefill })
    .from(entries)
    .where(
      and(
        eq(entries.eventId, actor.event_id),
        eq(entries.claimedBy, actor.user_id),
        eq(entries.status, "claimed"),
      ),
    )
    .limit(1);
  const prefill = entry?.prefill ?? (await verifiedPrefill(tx, actor));
  if (!prefill) return null;
  return {
    event_id: actor.event_id,
    version: form.version,
    claimed_by: actor.user_id,
    status: entry ? "claimed" : "verified",
    suggestions: mapped.flatMap(({ id, field }) => {
      const value = prefill[field];
      return typeof value === "string" ? [{ question_id: id, value }] : [];
    }),
  };
}

export function viewMine(runtime: RosterRuntime, prior: Applicant, requested?: number) {
  return rosterTransaction<RegistrationMine>(runtime, prior.event_id, async (tx) => {
    const actor = await lockedApplicant(runtime, tx, prior, "read");
    const current = await formAt(tx, actor.event_id);
    if (!current?.enabled && !actor.historyOnly) return { enabled: false, complete: true };
    // 本人只读历史时默认到最后一次已交版本，不展示未提交的新题、草稿或名单建议。
    const versions = await submittedVersions(tx, actor);
    const version = requested ?? (actor.historyOnly ? versions[0] : undefined);
    if (actor.historyOnly && (!version || !versions.includes(version))) throw stopped();
    const historical = version !== undefined && version !== current?.version;
    const form = historical ? await formAt(tx, actor.event_id, version) : current;
    if (!form?.enabled) throw new AppError("not_found", "没有这一版报名答卷");
    const stored = await mySheet(tx, form, actor);
    if (actor.historyOnly && stored?.status !== "submitted") throw stopped();
    if (historical && !stored) throw new AppError("not_found", "没有这一版报名答卷");
    const sheet = stored && readAnswers(stored, { ...actor, role: null });
    const correction =
      !historical && actor.mayCorrect && sheet?.status === "submitted"
        ? sheet.submission_id
        : undefined;
    const prefill =
      historical || (sheet?.status === "submitted" && !correction)
        ? null
        : await prefillFor(tx, form, actor);
    return {
      enabled: true,
      form: { ...form, questions: form.questions.filter((question) => question.active) },
      sheet: sheet && { status: sheet.status, answers: sheet.answers },
      submitted_versions: versions,
      ...(correction && { correction_of: correction }),
      prefill: readPrefill(form, actor, prefill),
      complete: await completeFor(tx, current, actor),
    };
  });
}

async function requireReader(runtime: RosterRuntime, reader: FormManager, tx: Transaction) {
  await lockedManager(runtime, tx, {
    eventId: reader.event_id,
    userId: reader.user_id,
    readOnly: true,
  });
  assertRetained(reader.deadline, runtime.clock());
}

export function viewForm(runtime: RosterRuntime, reader: FormManager, version?: number) {
  return rosterTransaction(runtime, reader.event_id, async (tx) => {
    await requireReader(runtime, reader, tx);
    return { form: await formAt(tx, reader.event_id, version) };
  });
}

export function viewSubmitted(
  runtime: RosterRuntime,
  reader: FormManager,
  filter: { version?: number; user_id?: string },
): Promise<RegistrationSubmissions> {
  if (reader.role !== "organizer") throw new AppError("forbidden", "只有管理者可以查看报名答案");
  return rosterTransaction(runtime, reader.event_id, async (tx) => {
    await requireReader(runtime, reader, tx);
    const form = await formAt(tx, reader.event_id, filter.version);
    if (!form) return { form: null, items: [] };
    const rows = await tx
      .select()
      .from(sheets)
      .where(
        and(
          eq(sheets.eventId, reader.event_id),
          eq(sheets.version, form.version),
          isNotNull(sheets.submissionId),
          filter.user_id ? eq(sheets.userId, filter.user_id) : undefined,
        ),
      )
      .orderBy(sheets.userId);
    await tx.insert(accessLog).values({
      eventId: reader.event_id,
      actorId: reader.user_id,
      action: "read_registration_answers",
      createdAt: runtime.clock(),
    });
    const items = rows.map((row) => {
      const { user_id, answers } = readAnswers(sheetFor(form, row), reader);
      return { user_id, answers };
    });
    assertRetained(reader.deadline, runtime.clock());
    return { form, items };
  });
}
