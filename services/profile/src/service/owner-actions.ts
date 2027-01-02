import { checkTextEdit, touchesImage } from "./editor-policy";
import type { ProfileRuntime } from "./runtime";
import { lensFor, prefetchLens } from "./lens";
import { OpError, type DraftTransaction, type SessionRow } from "./types";
import { ensureSession, loadDraft, save } from "./draft";
import { seedLayout, unplace } from "./layout";
import { AppError } from "@jiaoji/server";
import { pickInto } from "./choices";
import { advancedStage, toFact, metaOf, sourceOf, type FactRow } from "../model";
import { meta, touch, validateItem } from "./facts";
import { RegistrationProfileFields, type Fact } from "@jiaoji/schema";
import { cardsFor } from "./cards";

function advanceChoices(session: SessionRow, rows: FactRow[]) {
  for (const row of rows) {
    const to = advancedStage(session.stage, row.blockType);
    if (to) session.stage = to;
  }
}

/** 界面上点选项卡：服务端直接写入 */
export async function pick(
  runtime: ProfileRuntime,
  userId: string,
  cardId: string,
  choices: string[],
) {
  const { db, clock } = runtime;

  const prefetched = await prefetchLens(runtime, userId);
  return db.transaction(async (tx) => {
    const transaction = tx as unknown as DraftTransaction;
    const session = await ensureSession(transaction, userId, true);
    const { eventId, lens } = await lensFor(runtime, userId, session, prefetched);
    const draft = await loadDraft(transaction, userId, runtime.selection);
    seedLayout(draft, lens);
    const card = cardsFor(session, draft).find((c) => c.id === cardId && c.type === "ask");
    if (!card) throw new AppError("not_found", "找不到这张选项卡");
    let result: ReturnType<typeof pickInto>;
    try {
      result = pickInto(
        userId,
        session,
        draft,
        lens,
        eventId,
        card,
        choices,
        { actor: "user" },
        clock(),
      );
    } catch (error) {
      if (error instanceof OpError) throw new AppError("validation_failed", error.message);
      throw error;
    }
    advanceChoices(session, result.rows);
    await save(runtime, transaction, userId, draft, session, lens, "user");
    return { notes: result.notes, applied: result.applied };
  });
}

/** 界面上点“对”：把这些事实标成已确认 */
export async function confirm(runtime: ProfileRuntime, userId: string, ids: string[]) {
  const { db, clock } = runtime;

  const prefetched = await prefetchLens(runtime, userId);
  return db.transaction(async (tx) => {
    const transaction = tx as unknown as DraftTransaction;
    const session = await ensureSession(transaction, userId, true);
    const { lens } = await lensFor(runtime, userId, session, prefetched);
    const draft = await loadDraft(transaction, userId, runtime.selection);
    const now = clock();
    const done: string[] = [];
    for (const id of ids) {
      const row = draft.rows.get(id);
      if (!row) continue;
      row.status = "confirmed";
      meta(row, { confirmedAt: now.toISOString() });
      touch(draft, row, now);
      done.push(id);
    }
    await save(runtime, transaction, userId, draft, session, lens, "user");
    return { confirmed: done };
  });
}

/** 界面上点“不要”：撤回这些事实 */
export async function reject(runtime: ProfileRuntime, userId: string, ids: string[]) {
  const { db, clock } = runtime;

  const prefetched = await prefetchLens(runtime, userId);
  return db.transaction(async (tx) => {
    const transaction = tx as unknown as DraftTransaction;
    const session = await ensureSession(transaction, userId, true);
    const { lens } = await lensFor(runtime, userId, session, prefetched);
    const draft = await loadDraft(transaction, userId, runtime.selection);
    const now = clock();
    const done: string[] = [];
    for (const id of ids) {
      const row = draft.rows.get(id);
      if (!row) continue;
      if (touchesImage(row.data))
        throw new AppError("validation_failed", "请先在照片选择器中移除图片");
      row.status = "withdrawn";
      unplace(draft, id);
      touch(draft, row, now);
      draft.rows.delete(id);
      done.push(id);
    }
    await save(runtime, transaction, userId, draft, session, lens, "user");
    return { withdrawn: done };
  });
}

type EditedFields = {
  text?: string;
  data?: Record<string, unknown>;
  audience?: Fact["audience"];
  aiUse?: Fact["aiUse"];
};

function originalEvidence(row: FactRow) {
  const prior = metaOf(row);
  if (prior.original) return prior.original;
  if (prior.origin === "user") return undefined;
  return { source: sourceOf(row), origin: prior.origin, quote: prior.quote };
}

function registrationEdit(row: FactRow, patch: EditedFields) {
  const registration = metaOf(row).registration;
  if (!registration) return patch;
  const aiUse = patch.aiUse?.filter((use) => use !== "build");
  if (!patch.data && patch.text === undefined) return { ...patch, aiUse };
  const field = registration.field;
  const text = patch.text ?? patch.data?.value;
  const fields = field === "role" ? { role: text } : { skills: [text] };
  const parsed = RegistrationProfileFields.safeParse(fields);
  if (
    !parsed.success ||
    typeof text !== "string" ||
    (patch.data && Object.keys(patch.data).some((key) => key !== "value")) ||
    (patch.data?.value !== undefined && patch.data.value !== text)
  )
    throw new AppError("validation_failed", "请核对填写内容和长度，不要写入联系方式。");
  meta(row, { registration: { ...registration, edited: true } });
  return { ...patch, aiUse, text: text.trim(), data: { value: text.trim() } };
}

function applyOwnerEdit(runtime: ProfileRuntime, row: FactRow, input: EditedFields) {
  const { clock } = runtime;
  const patch = registrationEdit(row, input);
  if (patch.audience) row.audience = patch.audience;
  if (patch.aiUse) row.aiUse = [...patch.aiUse];
  if (patch.text === undefined && patch.data === undefined) return;
  try {
    checkTextEdit(patch.data);
    const next = patch.data
      ? { ...((row.data ?? {}) as Record<string, unknown>), ...patch.data }
      : ((row.data ?? {}) as Record<string, unknown>);
    const { data } = validateItem(row.blockType, next, patch.text);
    row.data = data;
  } catch (error) {
    if (error instanceof OpError) throw new AppError("validation_failed", error.message);
    throw error;
  }
  if (patch.text) row.text = patch.text.slice(0, 500);
  row.status = "confirmed";
  const original = originalEvidence(row);
  row.sourceKind = "user_edit";
  meta(row, {
    origin: "user",
    by: "user",
    original,
    src: { kind: "user_edit" },
    confirmedAt: clock().toISOString(),
  });
}

/** 本人在界面上直接改一条：校验后标成已确认，AI 之后不能改回去 */
export async function userEdit(
  runtime: ProfileRuntime,
  userId: string,
  id: string,
  patch: EditedFields,
) {
  const { db, clock } = runtime;

  const prefetched = await prefetchLens(runtime, userId);
  return db.transaction(async (tx) => {
    const transaction = tx as unknown as DraftTransaction;
    const session = await ensureSession(transaction, userId, true);
    const { lens } = await lensFor(runtime, userId, session, prefetched);
    const draft = await loadDraft(transaction, userId, runtime.selection);
    const row = draft.rows.get(id);
    if (!row) throw new AppError("not_found", "找不到这条内容");
    applyOwnerEdit(runtime, row, patch);
    touch(draft, row, clock());
    await save(runtime, transaction, userId, draft, session, lens, "user");
    return { fact: toFact(row) };
  });
}
