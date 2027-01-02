import { createHash, randomUUID } from "node:crypto";
import { EventPhase, Uuid } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { z } from "zod";
import type { JournalEntry, UsageEntry } from "./types";

const uuid = Uuid.transform((id) => id.toLowerCase());
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const positive = z.int().positive();
const tokens = z.int().min(0).max(2_147_483_647);
const member = z.strictObject({
  user_id: uuid,
  pub_no: positive,
  consent_revision: digest.optional(),
  needs: z.array(z.strictObject({ id: uuid, version: positive })),
});
const snapshot = z.strictObject({
  eventId: uuid,
  viewer: member,
  candidate: member,
  revision: digest,
});

const display = z
  .strictObject({
    recommendationId: uuid.optional(),
    eventId: uuid,
    viewerId: uuid,
    targetId: uuid,
    viewerAdmissionId: uuid,
    targetAdmissionId: uuid,
    surface: z.enum(["discover", "dialogue", "team"]),
    sessionId: uuid.nullish(),
    phaseId: EventPhase.shape.id.nullable(),
    phaseVersion: tokens,
    directionKey: digest,
    teamBoardId: uuid.nullish(),
    teamId: uuid.nullish(),
    snapshot,
  })
  .refine(
    (item) =>
      item.viewerId !== item.targetId &&
      item.snapshot.eventId === item.eventId &&
      item.snapshot.viewer.user_id === item.viewerId &&
      item.snapshot.candidate.user_id === item.targetId &&
      (item.surface === "dialogue") === Boolean(item.sessionId) &&
      (item.surface === "team") === Boolean(item.teamBoardId) &&
      (item.surface === "team") === Boolean(item.teamId),
  );

const call = z.strictObject({
  userId: uuid,
  eventId: uuid,
  callId: uuid.optional(),
  prompt: tokens.nullish(),
  completion: tokens.nullish(),
});

export const reaction = z.enum(["known", "skip", "interested"]);

export function directionKey(...parts: (string | number | null)[]) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

function invalid() {
  return new AppError("validation_failed", "推荐记录格式不正确，请刷新后重试");
}

export function checked<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw invalid();
  return parsed.data;
}

export const idOf = (id: string) => checked(uuid, id);
export const keyOf = (key: string) => checked(digest, key);

function entry(input: JournalEntry): Required<JournalEntry> {
  const value = checked(display, input);
  return {
    ...value,
    recommendationId: value.recommendationId ?? randomUUID(),
    sessionId: value.sessionId ?? null,
    teamBoardId: value.teamBoardId ?? null,
    teamId: value.teamId ?? null,
  };
}

export function batch(input: readonly JournalEntry[]) {
  const items = input.map(entry);
  const first = items[0];
  if (!first) return [];
  const targets = new Set<string>(),
    ids = new Set<string>();
  for (const item of items) {
    if (
      first.viewerId !== item.viewerId ||
      first.viewerAdmissionId !== item.viewerAdmissionId ||
      first.eventId !== item.eventId ||
      targets.has(item.targetId) ||
      ids.has(item.recommendationId)
    )
      throw invalid();
    targets.add(item.targetId);
    ids.add(item.recommendationId);
  }
  return items;
}

export function usageEntry(input: UsageEntry): Required<UsageEntry> {
  const value = checked(call, input);
  return {
    ...value,
    callId: value.callId ?? randomUUID(),
    prompt: value.prompt ?? null,
    completion: value.completion ?? null,
  };
}

export function conflict() {
  return new AppError("conflict", "记录编号已使用，请刷新后重试");
}

export async function protectJournal<T>(work: () => Promise<T>) {
  try {
    return await work();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("unavailable", "暂时无法核对推荐记录，请稍后重试");
  }
}
