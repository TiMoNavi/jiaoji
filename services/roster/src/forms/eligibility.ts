import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { ROSTER_INTERNAL, type InternalApi, type RegistrationForm } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, desc, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import {
  registrationAnswers as sheets,
  registrationChecks,
  registrationForms as forms,
} from "../db";
import { rosterTransaction } from "../service/locking";
import type { Transaction } from "../service/types";
import { discardExpiredChecks } from "./checks";
import { formAt, formSnapshot, sheetFor } from "./storage";
import { answersComplete } from "./submissions";
import { parseInput } from "./validation";

type RosterApi = InternalApi<typeof ROSTER_INTERNAL>;
type BeginRequest = Parameters<RosterApi["beginRegistration"]>[0];
type FinishRequest = Parameters<RosterApi["finishRegistration"]>[0];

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

async function eligibleUsers(tx: Transaction, eventId: string, users: string[]) {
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

export async function beginRegistration(db: Db, input: BeginRequest) {
  const batch = parseInput(
    ROSTER_INTERNAL.beginRegistration.input,
    input,
    "请检查活动和报名成员编号",
  );
  const eventId = batch.event_id.toLowerCase();
  const users = batch.user_ids.map((id) => id.toLowerCase());
  return rosterTransaction({ db }, eventId, async (tx) => {
    const token = randomUUID();
    if (token === eventId) throw new AppError("unavailable", "请稍后重新核对报名状态");
    const eligible = await eligibleUsers(tx, eventId, users);
    await discardExpiredChecks(tx, eventId, eligible.length > 0);
    if (eligible.length) {
      // 等锁和核验不占用保护期。使用数据库实际时钟，多实例按同一时间判断是否失效。
      await tx.insert(registrationChecks).values({
        token,
        eventId,
        until: sql`clock_timestamp() + interval '60 seconds'`,
      });
    }
    return { token, eligible };
  }).catch((error: unknown) => {
    if (error instanceof AppError) throw error;
    throw new AppError("unavailable", "暂时无法核对报名答案，请稍后重试");
  });
}

export async function finishRegistration(db: Db, input: FinishRequest) {
  const { token } = parseInput(
    ROSTER_INTERNAL.finishRegistration.input,
    input,
    "请检查本批报名编号",
  );
  try {
    await db
      .delete(registrationChecks)
      .where(
        and(
          eq(registrationChecks.token, token),
          ne(registrationChecks.token, registrationChecks.eventId),
        ),
      );
  } catch {
    throw new AppError("unavailable", "暂时无法结束这次报名核验，请稍后重试");
  }
  return {};
}
