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
import type { FormManager } from "./permissions";
import { rosterTransaction } from "../service/locking";
import type { RosterRuntime } from "../service/runtime";
import type { Transaction } from "../service/types";
import { editForm, type FormActor } from "./access";
import { formAt, formRow, mySheet, storeSheet, submissions, writeError } from "./storage";
import { saveDraft, submitForm } from "./submissions";
import { registrationForms } from "./tables";
import { prefillFor } from "./views";
import { assertEditable } from "./checks";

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

export function submit(
  runtime: RosterRuntime,
  actor: FormActor,
  input: RegistrationSubmitInput,
): Promise<RegistrationSubmitResult> {
  return rosterTransaction(runtime, actor.event_id, async (tx) => {
    const form = await requireForm(tx, actor);
    const existing = await submissions(tx, actor, input);
    const now = runtime.clock();
    const prefill =
      existing.length || input.confirm_prefill ? null : await prefillFor(tx, form, actor, now);
    const result = submitForm(form, actor, input, { existing, prefill });
    if (!result.replayed) await storeSheet(tx, result.sheet, now);
    return { replayed: result.replayed };
  }).catch(writeError);
}
