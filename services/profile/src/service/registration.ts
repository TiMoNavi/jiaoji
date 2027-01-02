import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { LensConfig, SaveProfileRegistration } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { facts as factsTable } from "../db";
import { metaOf, type FactMeta, type FactRow } from "../model";
import { ensureSession, loadDraft, save } from "./draft";
import { meta, rowFor, touch, validateItem } from "./facts";
import { place, seedLayout } from "./layout";
import { lensFor, prefetchLens } from "./lens";
import type { ProfileRuntime } from "./runtime";
import { OpError, type Draft, type DraftTransaction } from "./types";

type Origin = NonNullable<FactMeta["registration"]>;
type Field = Origin["field"];
type Answer = { field: Field; text: string };
const labels = { role: "身份", skills: "会什么" };

// 只保留原值的去重标记，用户改写后不再另存一份报名正文或活动编号。
function keyOf(field: Field, text: string) {
  const normalized = text.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
  return createHash("sha256")
    .update(field + "\n" + normalized)
    .digest("hex");
}

function entries(answers: SaveProfileRegistration["answers"]) {
  const rows: Answer[] = [];
  if (answers.role) rows.push({ field: "role", text: answers.role });
  for (const text of answers.skills ?? []) rows.push({ field: "skills", text });
  return rows;
}

function priorField(row: FactRow) {
  const source = metaOf(row).registration;
  if (source) return source.field;
  if (row.blockType !== "about") return;
  const data = row.data as { label?: string; kind?: string };
  if (data.kind !== "info") return;
  if (data.label === labels.role) return "role";
  if (data.label === labels.skills) return "skills";
}

async function known(transaction: DraftTransaction, userId: string, draft: Draft) {
  const seen = new Set<string>();
  for (const row of draft.rows.values()) {
    const field = priorField(row);
    if (!field) continue;
    const prior = metaOf(row).registration;
    if (prior) seen.add(prior.key);
    if (field === "role") seen.add("role");
    seen.add(keyOf(field, row.text));
  }
  const removed = await transaction
    .select({
      sourceRef: factsTable.sourceRef,
      sourceKind: factsTable.sourceKind,
      text: factsTable.text,
    })
    .from(factsTable)
    .where(and(eq(factsTable.userId, userId), eq(factsTable.status, "withdrawn")));
  for (const row of removed) {
    const prior = metaOf(row).registration;
    if (!prior) continue;
    seen.add(prior.key);
    seen.add(keyOf(prior.field, row.text));
  }
  return seen;
}

type Change = { draft: Draft; userId: string; lens: LensConfig; now: Date };

function add(change: Change, answer: Answer, key: string) {
  const { draft, userId, lens, now } = change;
  const { field, text } = answer;
  const value = { kind: "info", label: labels[field], value: text };
  try {
    const { data } = validateItem("about", value, text);
    const row = rowFor(userId, "about", data, text, {
      origin: "user",
      by: "user",
      eventId: null,
      src: { kind: "user_edit" },
      now,
    });
    row.aiUse = ["match_rank", "match_cite"];
    meta(row, { registration: { field, key } });
    place(draft, lens, row);
    touch(draft, row, now);
  } catch (error) {
    if (error instanceof OpError)
      throw new AppError("validation_failed", "请检查报名内容，不带入联系方式。");
    throw error;
  }
}

export async function saveRegistration(
  runtime: ProfileRuntime,
  userId: string,
  input: SaveProfileRegistration,
) {
  if (
    input.user_id.toLowerCase() !== userId.toLowerCase() ||
    !runtime.selection?.event ||
    !runtime.selection.admissionId
  ) {
    throw new AppError("forbidden", "请用本场报名账号重新进入活动");
  }
  const prefetched = await prefetchLens(runtime, userId);
  if (prefetched.user?.status !== "active")
    throw new AppError("not_found", "账号不可用，请重新登录");
  await runtime.db.transaction(async (tx) => {
    const transaction = tx as unknown as DraftTransaction;
    const session = await ensureSession(transaction, userId, true);
    const draft = await loadDraft(transaction, userId, runtime.selection);
    if (input.draft_version !== draft.rev)
      throw new AppError("version_conflict", "草稿已更新，请重新读取再带入");
    const { lens } = await lensFor(runtime, userId, session, prefetched);
    const seen = await known(transaction, userId, draft);
    const change = { draft, userId, lens, now: runtime.clock() };
    seedLayout(draft, lens);
    for (const entry of entries(input.answers)) {
      const key = keyOf(entry.field, entry.text);
      if (seen.has(key) || seen.has(entry.field)) continue;
      add(change, entry, key);
      seen.add(key);
    }
    if (draft.changed.size) await save(runtime, transaction, userId, draft, session, lens, "user");
  });
}
