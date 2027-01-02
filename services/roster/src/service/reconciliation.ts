import type { Db } from "@jiaoji/db";
import type { InternalApi, ROSTER_INTERNAL, SIGNUP_INTERNAL } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, eq, isNotNull } from "drizzle-orm";
import { entries, registrationAnswers } from "../db";
import { formAt } from "../forms/storage";
import { lockedManager, manager, record, requireManager } from "./access";
import { validClassName } from "./class-name";
import { rosterTransaction } from "./locking";
import { assertRetained, type RosterAuthority } from "./retention";
import type { Transaction } from "./types";

type Request = Parameters<InternalApi<typeof ROSTER_INTERNAL>["reconciliation"]>[0];
type Roster = Awaited<ReturnType<InternalApi<typeof SIGNUP_INTERNAL>["roster"]>>;

function byAdmission({ members }: Roster) {
  const users = new Set(members.map((member) => member.id.toLowerCase()));
  const admissions = new Map<string, string>();
  const seen = new Set<string>();
  for (const member of members) {
    const id = member.id.toLowerCase();
    const admission = member.admission_id?.toLowerCase();
    if (!admission) continue;
    if (seen.has(admission) || admissions.has(id) || users.has(admission)) {
      throw new AppError("conflict", "本场入场记录不一致，请核对后再导出");
    }
    admissions.set(id, admission);
    seen.add(admission);
  }
  return admissions;
}

async function classLabels(tx: Transaction, eventId: string, admissions: Map<string, string>) {
  const claimed = await tx
    .select({ owner: entries.claimedBy, label: entries.className })
    .from(entries)
    .where(
      and(
        eq(entries.eventId, eventId),
        eq(entries.status, "claimed"),
        isNotNull(entries.claimedBy),
        isNotNull(entries.className),
      ),
    );
  const seen = new Set<string>();
  return claimed.flatMap(({ owner, label }) => {
    const admission = owner && admissions.get(owner);
    if (!admission || !label || !validClassName(label)) return [];
    if (seen.has(admission))
      throw new AppError("conflict", "出现重复的班级归属，请核对名单后再导出");
    seen.add(admission);
    return [{ admission_id: admission, class_name: label }];
  });
}

async function submittedAdmissions(
  tx: Transaction,
  eventId: string,
  admissions: Map<string, string>,
) {
  const rows = await tx
    .selectDistinct({ owner: registrationAnswers.userId })
    .from(registrationAnswers)
    .where(
      and(eq(registrationAnswers.eventId, eventId), isNotNull(registrationAnswers.submissionId)),
    );
  return rows.flatMap((row) => admissions.get(row.owner) ?? []);
}

/** 每次导出重新核对身份。只关联本次入场，历史记录没有入场标识时保持空白。 */
export async function reconciliation(
  db: Db,
  authority: RosterAuthority | undefined,
  input: Request,
) {
  if (!authority?.signups.standing || !authority.signups.roster || !authority.events.lockedBrief) {
    throw new AppError("unavailable", "暂时无法核对本场名单，请稍后重试");
  }
  const eventId = input.event_id.toLowerCase();
  const userId = input.user_id.toLowerCase();
  const clock = authority.clock ?? (() => new Date());
  const signups = {
    standing: authority.signups.standing,
    membership: authority.signups.membership,
  };
  const events = { lockedBrief: authority.events.lockedBrief };
  const roster = authority.signups.roster;
  const deadline = await manager({ events: authority.events, signups, clock }, userId, eventId);
  return rosterTransaction({ db }, eventId, async (tx) => {
    await lockedManager({ events, signups, clock }, tx, { userId, eventId, readOnly: true });
    const admissions = byAdmission(await roster({ event_id: eventId }, tx));
    await requireManager(signups, userId, eventId, tx);
    assertRetained(deadline, clock());
    const classes = await classLabels(tx, eventId, admissions);
    const submitted = await submittedAdmissions(tx, eventId, admissions);
    const form = await formAt(tx, eventId);
    const enabled = Boolean(form?.enabled && form.questions.some((question) => question.active));
    await record(tx, eventId, userId, "export_reconciliation", clock());
    assertRetained(deadline, clock());
    return { classes, submitted, form_enabled: enabled };
  });
}
