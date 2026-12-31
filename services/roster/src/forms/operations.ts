import type {
  RegistrationDraftInput,
  RegistrationDraftResult,
  RegistrationFormChange,
  RegistrationFormResult,
  RegistrationSubmitInput,
  RegistrationSubmitResult,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { lockedManager, record } from "../service/access";
import { requireEmptyDraft } from "../service/registration-proof";
import { assertRetained } from "../service/retention";
import { lockedApplicant, type Applicant, type FormManager } from "./permissions";
import { rosterTransaction } from "../service/locking";
import type { RosterRuntime } from "../service/runtime";
import type { Transaction } from "../service/types";
import { editForm, type FormActor } from "./access";
import {
  formAt,
  formRow,
  mySheet,
  replaceSubmission,
  storeSheet,
  submissions,
  writeError,
} from "./storage";
import { saveDraft, submitForm } from "./submissions";
import { registrationForms } from "./tables";
import { prefillFor } from "./views";

async function requireForm(tx: Transaction, actor: FormActor) {
  const current = await formAt(tx, actor.event_id);
  if (!current) throw new AppError("conflict", "本场未启用报名表，请返回活动继续报名");
  return current;
}

export function revise(
  runtime: RosterRuntime,
  reader: FormManager,
  input: RegistrationFormChange,
): Promise<RegistrationFormResult> {
  const eventId = reader.event_id;
  const { initial_setup: initial, ...change } = input;
  return rosterTransaction(runtime, eventId, async (tx) => {
    const event = await lockedManager(runtime, tx, { eventId, userId: reader.user_id, initial });
    assertRetained(reader.deadline, runtime.clock());
    if (initial) await requireEmptyDraft(tx, event, "approval");
    const form = editForm(await formAt(tx, eventId), reader, change);
    if (initial && (!form.enabled || !form.questions.some((question) => question.active)))
      throw new AppError("validation_failed", "请选好报名问题，或不添加问题直接发布");
    const [saved] = await tx
      .insert(registrationForms)
      .values(formRow(form))
      .onConflictDoNothing()
      .returning({ version: registrationForms.version });
    if (!saved) throw new AppError("version_conflict", "报名表已更新，请刷新后重新编辑");
    const action = initial ? "initial_form" : "edit_registration_form";
    await record(tx, eventId, reader.user_id, action, runtime.clock());
    assertRetained(reader.deadline, runtime.clock());
    return { form };
  }).catch(writeError);
}

export function draft(
  runtime: RosterRuntime,
  actor: Applicant,
  input: RegistrationDraftInput,
): Promise<RegistrationDraftResult> {
  return rosterTransaction(runtime, actor.event_id, async (tx) => {
    await lockedApplicant(runtime, tx, actor, "write");
    const form = await requireForm(tx, actor);
    const sheet = saveDraft(form, actor, input, await mySheet(tx, form, actor));
    await storeSheet(tx, sheet, runtime.clock());
    return { status: sheet.status };
  }).catch(writeError);
}

async function prepare(
  runtime: RosterRuntime,
  prior: Applicant,
  input: RegistrationSubmitInput,
): Promise<RegistrationSubmitResult> {
  return rosterTransaction(runtime, prior.event_id, async (tx) => {
    const actor = await lockedApplicant(runtime, tx, prior, "write");
    const form = await requireForm(tx, actor);
    const existing = await submissions(tx, actor, input);
    const now = runtime.clock();
    const correction = input.correction_of && actor.mayCorrect;
    const replay = existing.some((row) => row.submission_id === input.submission_id);
    const needsPrefill = !input.confirm_prefill && !replay && (!existing.length || correction);
    const prefill = needsPrefill ? await prefillFor(tx, form, actor) : null;
    const { sheet, replayed } = submitForm(form, actor, input, {
      existing,
      prefill,
      mayCorrect: actor.mayCorrect,
    });
    if (replayed) return { replayed };
    if (input.correction_of) {
      await replaceSubmission(tx, sheet, input.correction_of, runtime.clock());
    } else {
      await storeSheet(tx, sheet, now);
      if (actor.state === "waitlisted")
        await runtime.signups.recheckAfterAnswers(tx, actor.event_id);
    }
    return { replayed };
  });
}

export async function submit(
  runtime: RosterRuntime,
  actor: Applicant,
  input: RegistrationSubmitInput,
): Promise<RegistrationSubmitResult> {
  try {
    return await prepare(runtime, actor, input);
  } catch (error) {
    writeError(error);
  }
}
