import { eq } from "drizzle-orm";
import { AppError } from "@jiaoji/server";
import type { LensConfig, SaveProfileFirstStep } from "@jiaoji/schema";
import { builderSessions, type FirstStepRecord } from "../../db";
import { containsContact, type FactRow } from "../../model";
import { ensureSession, loadDraft, save } from "../draft";
import { meta, rowFor, touch, validateItem } from "../facts";
import { place, seedLayout, unplace } from "../layout";
import { lensFor, prefetchLens } from "../lens";
import { touchesImage } from "../editor-policy";
import { confirmSelection } from "../event";
import type { ProfileRuntime } from "../runtime";
import { OpError, type Draft, type DraftTransaction } from "../types";
import { checkSources } from "./sources";
import { readFirstStep } from "./read";

type Change = { draft: Draft; userId: string; lens: LensConfig; now: Date; step: FirstStepRecord };
type Choice = NonNullable<SaveProfileFirstStep["offer"]>;

const blocks = {
  offerId: "offers",
  interestId: "interests",
  madeId: "projects",
  partId: "projects",
  headline: "cover",
} as const;
type Field = keyof typeof blocks;

function fieldsFor(key: Field, value: Choice, prior?: Record<string, unknown>) {
  if (key === "headline") return { headline: value.text };
  if (key === "madeId" || key === "partId") {
    const title = key === "madeId" ? "我做过的事" : "我负责的部分";
    return { title, ...prior, description: value.text };
  }
  return { ...prior, title: value.text, category: value.category };
}

function writeEntry(change: Change, key: Field, value: Choice, row?: FactRow) {
  const { draft, userId, lens, now } = change;
  const prior = row?.data as Record<string, unknown> | undefined;
  if (row && row.text === value.text && prior?.category === value.category) return row.id;
  const block = blocks[key];
  const next = fieldsFor(key, value, prior);
  const { data } = validateItem(block, next, value.text);
  const item =
    row ??
    rowFor(userId, block, data, value.text, {
      eventId: null,
      origin: "user",
      src: { kind: "user_edit" },
      by: "user",
      now,
    });
  if (!row) place(draft, lens, item);
  item.data = data;
  item.text = value.text;
  item.status = "draft";
  meta(item, { origin: "user", by: "user", confirmedAt: undefined });
  touch(draft, item, now);
  return item.id;
}

function updateEntry(change: Change, key: Exclude<Field, "headline">, value: Choice | null) {
  const { draft, step, now } = change;
  const id = step[key];
  const block = blocks[key];
  const row = id ? draft.rows.get(id) : undefined;
  if (row && row.blockType !== block) throw new AppError("conflict", "栏目已变化，请刷新后重试");
  if (value) {
    step[key] = writeEntry(change, key, value, row);
    return;
  }
  if (row) {
    if (touchesImage(row.data)) throw new AppError("validation_failed", "请先移除此项关联的照片");
    row.status = "withdrawn";
    touch(draft, row, now);
    draft.rows.delete(row.id);
    unplace(draft, row.id);
  }
  delete step[key];
}

function addHeadline(change: Change, headline: string) {
  if ([...change.draft.rows.values()].some((row) => row.blockType === "cover"))
    throw new AppError("conflict", "已有一句话介绍，请在「核对」中修改。");
  writeEntry(change, "headline", { text: headline });
}

function apply(change: Change, input: SaveProfileFirstStep) {
  if (input.display_name !== undefined) change.step.displayName = input.display_name;
  try {
    if (input.headline !== undefined) addHeadline(change, input.headline);
    if (input.offer !== undefined) updateEntry(change, "offerId", input.offer);
    for (const name of ["made", "part", "interest"] as const) {
      const text = input[name];
      if (text !== undefined) updateEntry(change, `${name}Id`, text ? { text } : null);
    }
  } catch (error) {
    if (error instanceof OpError) throw new AppError("validation_failed", error.message);
    throw error;
  }
}

async function storeFirstStep(
  runtime: ProfileRuntime,
  userId: string,
  input: SaveProfileFirstStep,
) {
  const prefetched = await prefetchLens(runtime, userId);
  if (prefetched.user?.status !== "active")
    throw new AppError("not_found", "账号不可用，请重新登录");
  const ids = input.material_ids?.map((id) => id.toLowerCase());
  await checkSources(runtime, userId, ids);
  if (ids?.length) await confirmSelection(runtime, prefetched);
  await runtime.db.transaction(async (tx) => {
    const transaction = tx as unknown as DraftTransaction;
    const session = await ensureSession(transaction, userId, true);
    const draft = await loadDraft(transaction, userId, runtime.selection);
    if (input.draft_version !== draft.rev)
      throw new AppError("version_conflict", "草稿已更新，请先刷新再保存");
    if (!session.firstStep && !ids)
      throw new AppError("validation_failed", "请先选择资料，或点略过");
    const step = { ...session.firstStep, materialIds: ids ?? session.firstStep?.materialIds ?? [] };
    const { lens } = await lensFor(runtime, userId, session, prefetched);
    seedLayout(draft, lens);
    apply({ draft, userId, lens, now: runtime.clock(), step }, input);
    if (JSON.stringify(session.firstStep) !== JSON.stringify(step)) {
      draft.layoutChanged = true;
      await tx
        .update(builderSessions)
        .set({ firstStep: step })
        .where(eq(builderSessions.userId, userId));
    }
    await save(runtime, transaction, userId, draft, session, lens, "user");
  });
}

export async function saveFirstStep(
  runtime: ProfileRuntime,
  userId: string,
  input: SaveProfileFirstStep,
) {
  if (
    [
      input.display_name,
      input.offer?.text,
      input.interest,
      input.headline,
      input.made,
      input.part,
    ].some(containsContact)
  )
    throw new AppError("validation_failed", "联系方式请在单独面板设置");
  await storeFirstStep(runtime, userId, input);
  return readFirstStep(runtime, userId);
}
