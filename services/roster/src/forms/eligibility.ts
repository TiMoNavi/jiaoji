import { RegistrationBatch, RegistrationEligibleIds, type RegistrationForm } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { registrationAnswers as sheets, registrationForms as forms } from "../db";
import type { Transaction } from "../service/types";
import { formAt, formSnapshot, sheetFor } from "./storage";
import { answersComplete } from "./submissions";
import { parseInput } from "./validation";

// 只返回已完成编号，不返回答卷或报名表。持有场次锁的调用方在同一事务中使用结果。
export async function eligibleUsers(tx: Transaction, eventId: string, userIds: string[]) {
  const input = parseInput(RegistrationBatch, { eventId, userIds }, "请检查活动和报名成员编号");
  return RegistrationEligibleIds.parse(
    await completed(
      tx,
      input.eventId.toLowerCase(),
      input.userIds.map((id) => id.toLowerCase()),
    ),
  );
}

// 同一批人可能提交过不同题版。每个旧版只读一次，避免随每一份答卷重复加载整套题。
async function submittedForms(tx: Transaction, current: RegistrationForm, versions: number[]) {
  const result = new Map([[current.version, current]]);
  const historical = [...new Set(versions)].filter((version) => version !== current.version);
  if (historical.length) {
    const previous = await tx
      .select()
      .from(forms)
      .where(and(eq(forms.eventId, current.event_id), inArray(forms.version, historical)));
    for (const row of previous) result.set(row.version, formSnapshot(row));
  }
  return result;
}

async function completed(tx: Transaction, eventId: string, users: string[]) {
  const current = await formAt(tx, eventId);
  if (!current?.enabled || !current.questions.some((q) => q.active && q.required)) return users;
  const latest = await tx
    .selectDistinctOn([sheets.userId])
    .from(sheets)
    .where(
      and(
        eq(sheets.eventId, eventId),
        inArray(sheets.userId, users),
        isNotNull(sheets.submissionId),
      ),
    )
    .orderBy(sheets.userId, desc(sheets.version));
  const versions = await submittedForms(
    tx,
    current,
    latest.map((row) => row.version),
  );
  const complete = new Set<string>();
  for (const row of latest) {
    const form = versions.get(row.version);
    if (!form) throw new AppError("unavailable", "暂时无法核对原题，请稍后再试");
    const actor = { event_id: eventId, user_id: row.userId };
    if (answersComplete(current, actor, sheetFor(form, row))) complete.add(row.userId);
  }
  return users.filter((id) => complete.has(id));
}
