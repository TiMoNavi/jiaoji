import {
  RegistrationAnswer,
  RegistrationForm,
  RegistrationFormChange,
  type EventRole,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/service-kit";
import { parseInput, requireVersion, validateAnswers } from "./validation";

/** 来自服务端会话与本场 signup.standing。待报名本人可能还没有成员身份。 */
export type FormActor = { event_id: string; user_id: string };
export type FormReader = FormActor & { role: EventRole | null };

/** 名单服务显式映射到报名题的建议，不传完整名单行或核验凭据。 */
export type FormPrefill = {
  event_id: string;
  version: number;
  claimed_by: string | null;
  status: "unclaimed" | "awaiting" | "verified" | "claimed";
  suggestions: RegistrationAnswer[];
};

/** form 由本场和版本号查回。保存答卷无需复制题目。 */
type Sheet = { form: RegistrationForm; user_id: string; answers: RegistrationAnswer[] };
export type DraftSheet = Sheet & { status: "draft" };
export type SubmittedSheet = Sheet & { status: "submitted"; submission_id: string };
export type AnswerSheet = DraftSheet | SubmittedSheet;

export function requireEvent(form: RegistrationForm, actor: FormActor) {
  if (form.event_id !== actor.event_id) throw new AppError("forbidden", "请通过本场活动打开报名表");
}

/** 总是生成新版本。旧版题目、停用前的必填状态和选项文字都保留在原快照。 */
export function editForm(current: RegistrationForm | null, actor: FormReader, input: unknown) {
  if (actor.role !== "organizer") throw new AppError("forbidden", "只有本场管理者可修改报名表");
  if (current) requireEvent(current, actor);
  const change = parseInput(
    RegistrationFormChange.omit({ initial_setup: true }),
    input,
    "请检查报名题、选项和编号",
  );
  requireVersion(current?.version ?? 0, change.version);
  return RegistrationForm.parse({
    ...change,
    event_id: actor.event_id,
    version: change.version + 1,
  });
}

export function readAnswers(sheet: AnswerSheet, reader: FormReader): AnswerSheet {
  requireEvent(sheet.form, reader);
  const owner = reader.user_id === sheet.user_id;
  if (!owner && (reader.role !== "organizer" || sheet.status !== "submitted")) {
    throw new AppError("forbidden", "你无法查看这份报名答案");
  }
  return structuredClone(sheet);
}

export function readPrefill(
  form: RegistrationForm,
  actor: FormActor,
  entry: FormPrefill | null,
): RegistrationAnswer[] {
  if (
    !form.enabled ||
    !entry ||
    (entry.status !== "claimed" && entry.status !== "verified") ||
    entry.claimed_by !== actor.user_id ||
    entry.event_id !== actor.event_id ||
    form.event_id !== actor.event_id ||
    entry.version !== form.version
  )
    return [];
  const suggestions = entry.suggestions.flatMap((item) => {
    const result = RegistrationAnswer.safeParse(item);
    return result.success ? [result.data] : [];
  });
  return validateAnswers(form, suggestions, "prefill");
}
