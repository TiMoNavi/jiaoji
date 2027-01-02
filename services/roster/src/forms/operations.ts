import type {
  RegistrationDraftInput,
  RegistrationDraftResult,
  RegistrationFormChange,
  RegistrationFormResult,
  RegistrationSubmitInput,
  RegistrationSubmitResult,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { accessLog } from "../db";
import { assertRetained } from "../service/retention";
import { mayCorrect, type Applicant, type FormManager } from "./permissions";
import { rosterTransaction } from "../service/locking";
import type { RosterRuntime } from "../service/runtime";
import type { Transaction } from "../service/types";
import { editForm, type FormActor, type SubmittedSheet } from "./access";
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
import { assertEditable, consumeCorrection, releaseCorrection, reserveCorrection } from "./checks";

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
  return rosterTransaction(runtime, eventId, async (tx) => {
    assertRetained(reader.deadline, runtime.clock());
    const form = editForm(await formAt(tx, eventId), reader, input);
    await assertEditable(tx, eventId);
    const [saved] = await tx
      .insert(registrationForms)
      .values(formRow(form))
      .onConflictDoNothing()
      .returning({ version: registrationForms.version });
    if (!saved) throw new AppError("version_conflict", "报名表已更新，请刷新后重新编辑");
    await tx.insert(accessLog).values({
      eventId,
      actorId: reader.user_id,
      action: "edit_registration_form",
      createdAt: runtime.clock(),
    });
    assertRetained(reader.deadline, runtime.clock());
    return { form };
  }).catch(writeError);
}

export function draft(
  runtime: RosterRuntime,
  actor: FormActor,
  input: RegistrationDraftInput,
): Promise<RegistrationDraftResult> {
  return rosterTransaction(runtime, actor.event_id, async (tx) => {
    const form = await requireForm(tx, actor);
    const sheet = saveDraft(form, actor, input, await mySheet(tx, form, actor));
    await storeSheet(tx, sheet, runtime.clock());
    return { status: sheet.status };
  }).catch(writeError);
}

type Correction = { stamp: string; original: string; sheet: SubmittedSheet };

async function prepare(
  runtime: RosterRuntime,
  actor: Applicant,
  input: RegistrationSubmitInput,
): Promise<RegistrationSubmitResult | Correction> {
  return rosterTransaction(runtime, actor.event_id, async (tx) => {
    const form = await requireForm(tx, actor);
    const existing = await submissions(tx, actor, input);
    const now = runtime.clock();
    const correction = input.correction_of && actor.mayCorrect;
    const replay = existing.some((row) => row.submission_id === input.submission_id);
    const needsPrefill = !input.confirm_prefill && !replay && (!existing.length || correction);
    const prefill = needsPrefill ? await prefillFor(tx, form, actor, now) : null;
    const { sheet, replayed } = submitForm(form, actor, input, {
      existing,
      prefill,
      mayCorrect: actor.mayCorrect,
    });
    if (replayed) return { replayed };
    if (input.correction_of) {
      const stamp = await reserveCorrection(tx, actor.event_id);
      return { stamp, original: input.correction_of, sheet };
    }
    await storeSheet(tx, sheet, now);
    return { replayed };
  });
}

async function correct(runtime: RosterRuntime, change: Correction) {
  const { sheet, original, stamp } = change;
  const eventId = sheet.form.event_id;
  try {
    const { member } = await runtime.signups.membership({
      event_id: eventId,
      user_id: sheet.user_id,
    });
    if (!mayCorrect(member, eventId))
      throw new AppError("forbidden", "当前报名状态不允许补正答卷，请刷新查看");
    await rosterTransaction(runtime, eventId, async (tx) => {
      await consumeCorrection(tx, eventId, stamp);
      await replaceSubmission(tx, sheet, original, runtime.clock());
    });
    return { replayed: false };
  } catch (error) {
    await releaseCorrection(runtime.db, eventId, stamp);
    throw error;
  }
}

export async function submit(
  runtime: RosterRuntime,
  actor: Applicant,
  input: RegistrationSubmitInput,
): Promise<RegistrationSubmitResult> {
  try {
    const result = await prepare(runtime, actor, input);
    return "replayed" in result ? result : await correct(runtime, result);
  } catch (error) {
    writeError(error);
  }
}
