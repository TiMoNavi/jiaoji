import type { Db } from "@jiaoji/db";
import { RegistrationForm } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, desc, eq, isNotNull, isNull, or } from "drizzle-orm";
import { rosterTransaction } from "../service/locking";
import type { Transaction } from "../service/types";
import type { AnswerSheet, FormActor, SubmittedSheet } from "./access";
import { answersComplete } from "./submissions";
import { registrationAnswers as sheets, registrationForms as forms } from "./tables";

// 驱动抛出的错误可能带有完整 SQL 参数，不能把问题和答案交给请求日志。
export function writeError(error: unknown): never {
  if (error instanceof AppError) throw error;
  throw new AppError("unavailable", "报名表暂时无法保存，请刷新核对后重试");
}

type Reader = Pick<Db, "select">;
type Snapshot = typeof forms.$inferSelect;
type Stored = typeof sheets.$inferSelect;

export function formSnapshot(row: Snapshot): RegistrationForm {
  return RegistrationForm.parse({
    event_id: row.eventId,
    version: row.version,
    enabled: row.enabled,
    questions: row.questions,
  });
}

export function sheetFor(form: RegistrationForm, row: Stored): AnswerSheet {
  const common = { form, user_id: row.userId, answers: row.answers };
  return row.submissionId
    ? { ...common, status: "submitted", submission_id: row.submissionId }
    : { ...common, status: "draft" };
}

export async function formAt(db: Reader, eventId: string, version?: number) {
  const [row] = await db
    .select()
    .from(forms)
    .where(and(eq(forms.eventId, eventId), version ? eq(forms.version, version) : undefined))
    .orderBy(desc(forms.version))
    .limit(1);
  if (version && !row) throw new AppError("not_found", "找不到这版报名表，请刷新后重试");
  return row ? formSnapshot(row) : null;
}

export function formRow(form: RegistrationForm) {
  return {
    eventId: form.event_id,
    version: form.version,
    enabled: form.enabled,
    questions: form.questions,
  };
}

function belongsTo(actor: FormActor) {
  return and(eq(sheets.eventId, actor.event_id), eq(sheets.userId, actor.user_id));
}

export async function mySheet(db: Reader, form: RegistrationForm, actor: FormActor) {
  const [row] = await db
    .select()
    .from(sheets)
    .where(and(belongsTo(actor), eq(sheets.version, form.version)));
  return row ? sheetFor(form, row) : null;
}

export async function submittedVersions(db: Reader, actor: FormActor) {
  const rows = await db
    .select({ version: sheets.version })
    .from(sheets)
    .where(and(belongsTo(actor), isNotNull(sheets.submissionId)))
    .orderBy(desc(sheets.version));
  return rows.map((row) => row.version);
}

// 常规校验只取最后一次提交。重试须同时查同号的旧答卷与同版的提交。
export async function submissions(
  db: Reader,
  actor: FormActor,
  retry?: { version: number; submission_id: string },
): Promise<SubmittedSheet[]> {
  const conflict =
    retry && or(eq(sheets.version, retry.version), eq(sheets.submissionId, retry.submission_id));
  const rows = await db
    .select({ sheet: sheets, form: forms })
    .from(sheets)
    .innerJoin(forms, and(eq(forms.eventId, sheets.eventId), eq(forms.version, sheets.version)))
    .where(and(belongsTo(actor), isNotNull(sheets.submissionId), conflict))
    .orderBy(desc(sheets.version))
    .limit(retry ? 2 : 1);
  return rows.map((row) => {
    const sheet = sheetFor(formSnapshot(row.form), row.sheet);
    if (sheet.status !== "submitted") throw new AppError("unavailable", "请稍后重新核对报名状态");
    return sheet;
  });
}

export async function storeSheet(tx: Transaction, sheet: AnswerSheet, updatedAt: Date) {
  const data = {
    answers: sheet.answers,
    submissionId: sheet.status === "submitted" ? sheet.submission_id : null,
    updatedAt,
  };
  const [saved] = await tx
    .insert(sheets)
    .values({
      eventId: sheet.form.event_id,
      version: sheet.form.version,
      userId: sheet.user_id,
      ...data,
    })
    .onConflictDoUpdate({
      target: [sheets.eventId, sheets.userId, sheets.version],
      set: data,
      setWhere: isNull(sheets.submissionId),
    })
    .returning({ version: sheets.version });
  if (!saved) throw new AppError("conflict", "已经提交，请刷新查看原答卷");
}

export async function replaceSubmission(
  tx: Transaction,
  sheet: SubmittedSheet,
  original: string,
  updatedAt: Date,
) {
  const [saved] = await tx
    .update(sheets)
    .set({ answers: sheet.answers, submissionId: sheet.submission_id, updatedAt })
    .where(
      and(
        eq(sheets.eventId, sheet.form.event_id),
        eq(sheets.userId, sheet.user_id),
        eq(sheets.version, sheet.form.version),
        eq(sheets.submissionId, original),
      ),
    )
    .returning({ version: sheets.version });
  if (!saved) throw new AppError("conflict", "原答卷已变化，请重新读取后再补正");
}

export async function completeFor(db: Reader, form: RegistrationForm | null, actor: FormActor) {
  if (!form?.enabled || !form.questions.some((q) => q.active && q.required)) return true;
  const [latest] = await submissions(db, actor);
  return answersComplete(form, actor, latest ?? null);
}

/** 仅供入场校验。题与答使用同一快照；数据库故障原样抛出，不等同于未启用。 */
export function registrationComplete(db: Db, eventId: string, userId: string) {
  const actor = { event_id: eventId.toLowerCase(), user_id: userId.toLowerCase() };
  return db.transaction(
    async (tx) => {
      const form = await formAt(tx, actor.event_id);
      return completeFor(tx, form, actor);
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

/** 供已验证创建者身份的活动复制流程调用。目标首版已存在时保留目标现场设置。 */
export function copyRegistrationForm(
  db: Db,
  sourceId: string,
  targetId: string,
  verifyTarget?: (tx: Transaction) => Promise<void>,
) {
  return rosterTransaction({ db }, targetId, async (tx) => {
    await verifyTarget?.(tx);
    const source = await formAt(tx, sourceId);
    if (!source?.enabled || (await formAt(tx, targetId))) return;
    const questions = source.questions.filter((q) => q.active);
    if (!questions.length) return;
    await tx
      .insert(forms)
      .values({ eventId: targetId, enabled: true, version: 1, questions })
      .onConflictDoNothing();
  }).catch(writeError);
}
